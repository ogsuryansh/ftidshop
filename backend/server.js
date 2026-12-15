const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const svgCaptcha = require('svg-captcha');
const { randomUUID: uuidv4 } = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
require('dotenv').config();
const nodemailer = require('nodemailer');
const { MailtrapClient } = require("mailtrap");
const otpStore = new Map(); // Key: adminId (string), Value: { otp, expiresAt }

const User = require('./models/User');
const Admin = require('./models/Admin');
const Order = require('./models/Order');
const Product = require('./models/Product');
const Settings = require('./models/Settings');
const telegramBot = require('./services/telegramBot');
const adminTelegramBot = require('./services/adminTelegramBot');
const { verifyPayment, getCoinRate, formatCryptoAmount } = require('./services/cryptoVerifier');

// ─── Wallet addresses helper ──────────────────────────────────────────
async function getWalletAddresses() {
    let settings = await Settings.findOne();
    if (!settings) settings = new Settings();
    return {
        USDT_TRC20: settings.walletUSDT_TRC20,
        BTC: settings.walletBTC,
        LTC: settings.walletLTC,
        SOL: settings.walletSOL,
        ETH: settings.walletETH,
        TON: settings.walletTON
    };
}

const app = express();
const PORT = process.env.PORT || 5000;

// ─── Lightweight In-Memory TTL Cache (speeds up warm serverless & VPS instances) ───
const apiCache = new Map();
function getCache(key) {
    const entry = apiCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        apiCache.delete(key);
        return null;
    }
    return entry.value;
}
function setCache(key, value, ttlMs = 30000) {
    apiCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}
function invalidateCache(...keys) {
    keys.forEach((k) => apiCache.delete(k));
}

const corsOptions = {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
    credentials: true,
    optionsSuccessStatus: 200
};

app.use(cors(corsOptions));

app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
    }
    next();
});

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Connect to MongoDB Atlas (Serverless compatible)
const DEFAULT_MONGO_URI = 'mongodb://vishalgiri0044_db_user:QKx6CHwd0yXdfa7r@ac-j0ezqav-shard-00-00.ahz11bx.mongodb.net:27017,ac-j0ezqav-shard-00-01.ahz11bx.mongodb.net:27017,ac-j0ezqav-shard-00-02.ahz11bx.mongodb.net:27017/arpanFtid?ssl=true&replicaSet=atlas-13luhs-shard-0&authSource=admin&retryWrites=true&w=majority';

let isConnected = false;
let connectPromise = null;
let hasSeeded = false;

const seedDefaults = async () => {
    if (hasSeeded) return;
    hasSeeded = true;
    try {
        const [adminCount, productCount, settingsCount] = await Promise.all([
            Admin.countDocuments(),
            Product.countDocuments(),
            Settings.countDocuments()
        ]);

        if (adminCount === 0) {
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash('admin123', salt);
            await new Admin({ username: 'admin', password: hashedPassword }).save();
            console.log('Default admin created: username (admin) password (admin123)');
        }

        if (productCount === 0) {
            const initialProducts = [
                // Tracking Updates
                { category: 'Tracking Updates', courier: 'UPS', name: 'Priority Return Scan', price: 70, desc: 'Priority return scan update for any city or state.', badge: null, active: true },
                { category: 'Tracking Updates', courier: 'UPS', name: 'Access Point Transit Update', price: 25, desc: 'Access Point transit update for any city.', badge: 'Click to read description', badgeColor: '#d9534f', active: true },
                { category: 'Tracking Updates', courier: 'FedEx', name: 'Driver Transit Update', price: 80, desc: 'FedEx Driver transit hold scan update.', badge: null, active: true },
                { category: 'Tracking Updates', courier: 'UPS', name: 'Worldwide Access Update', price: 25, desc: 'Worldwide Access Point transit service for international tracking.', badge: 'Click to read description', badgeColor: '#d9534f', active: true },
                { category: 'Tracking Updates', courier: 'UPS', name: 'Manual Return Scan', price: 35, desc: 'Manual return scan service.', badge: null, active: true },
                // United States US
                { category: 'United States US', courier: 'UPS', name: 'California Transit Hold (Very Limited)', price: 45, desc: 'Specialized transit hold method for California region shipments with high success rate.', badge: 'Click to read description', badgeColor: '#d9534f', active: true },
                { category: 'United States US', courier: 'UPS', name: 'UPS Delivery Hold (must be in transit = yes)', price: 60, desc: 'Delivery hold scan update for active UPS packages currently in transit.', badge: null, active: true },
                { category: 'United States US', courier: 'UPS', name: 'UPS Return Redirect', price: 60, desc: 'Return redirect scan process for UPS packages.', badge: null, active: true },
                { category: 'United States US', courier: 'UPS', name: 'UPS Store Transit Update', price: 45, desc: 'Transit hold method performed via physical UPS Store dropoffs.', badge: 'Click to read description', badgeColor: '#d9534f', active: true },
                { category: 'United States US', courier: 'UPS', name: 'Access Point Worldwide', price: 30, desc: 'Worldwide Access Point transit service for international UPS tracking.', badge: 'Click to read description', badgeColor: '#d9534f', active: true },
                // Canada CA
                { category: 'Canada CA', courier: 'Canada Post', name: 'Standard Scan V3', price: 20, desc: 'Standard Version 3 processing. High speed delivery status update.', badge: 'Label is required', badgeColor: '#4caf50', active: true },
                { category: 'Canada CA', courier: 'Canada Post', name: 'Transit Hold', price: 35, desc: 'Transit hold scan update for Canadian courier shipments.', badge: 'Label is required', badgeColor: '#4caf50', active: true },
                { category: 'Canada CA', courier: 'Canada Post', name: 'No Arrival Update', price: 35, desc: 'No Arrival update for Canadian carriers.', badge: 'Label is required', badgeColor: '#4caf50', active: true },
                // Germany DE
                { category: 'Germany DE', courier: 'DHL', name: 'Standard Scan V3', price: 25, desc: 'Standard Version 3 processing for EU / Germany shipments.', badge: 'Label is required', badgeColor: '#4caf50', active: true },
                { category: 'Germany DE', courier: 'DHL', name: 'Transit Hold', price: 40, desc: 'Transit hold scan update for German couriers.', badge: 'Label is required', badgeColor: '#4caf50', active: true },
                { category: 'Germany DE', courier: 'DHL', name: 'No Arrival Update', price: 40, desc: 'No Arrival update for European carriers.', badge: 'Label is required', badgeColor: '#4caf50', active: true }
            ];
            await Product.insertMany(initialProducts);
            console.log('Initial product catalog seeded successfully.');
        }

        if (settingsCount === 0) {
            await new Settings().save();
            console.log('Default settings created.');
        }
    } catch (err) {
        hasSeeded = false;
        console.error('MongoDB seeding error:', err);
    }
};

const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        isConnected = true;
        return;
    }

    if (!connectPromise) {
        const mongoUri = process.env.MONGO_URI || DEFAULT_MONGO_URI;
        connectPromise = mongoose.connect(mongoUri, {
            serverSelectionTimeoutMS: 20000,
            connectTimeoutMS: 20000,
            socketTimeoutMS: 45000,
            maxPoolSize: 10
        }).then(async (conn) => {
            isConnected = true;
            console.log('MongoDB Connected to Atlas...');
            await seedDefaults();
            return conn;
        }).catch((err) => {
            isConnected = false;
            connectPromise = null;
            throw err;
        });
    }

    await connectPromise;
};

app.use(async (req, res, next) => {
    try {
        await connectDB();
        next();
    } catch (err) {
        console.error('MongoDB connection error:', err);
        res.status(500).json({ error: 'Database connection error: ' + err.message });
    }
});

const speakeasy = require('speakeasy');
const QRCode = require('qrcode');

// Heleket domain verification route
app.get(['/api/heleket', '/api/heleket.txt', '/heleket.txt', '/heleket=097c4569', '/heleket=097c4569.txt'], (req, res) => {
    res.type('text/plain').send('heleket=097c4569');
});

// Trybit domain verification routes
app.get([
    '/trybit-ktz9odgtprwuyub0l2e48wedex47ny05.txt',
    '/api/trybit-ktz9odgtprwuyub0l2e48wedex47ny05.txt',
    '/trybit-ktz9odgtprwuyub012e48wedex47ny05.txt',
    '/api/trybit-ktz9odgtprwuyub012e48wedex47ny05.txt'
], (req, res) => {
    res.type('text/plain').send('ktz9odgtprwuyub0l2e48wedex47ny05');
});

// ─── Trybit payment gateway ───────────────────────────────────────────────────
const trybit = require('./services/trybit');

// Marks an order as paid exactly once (atomic, idempotent) and applies deposit credit.
async function markOrderPaid(orderId, { txHash, trybitCurrency } = {}) {
    const updated = await Order.findOneAndUpdate(
        { _id: orderId, paymentStatus: { $ne: 'Paid' } },
        { paymentStatus: 'Paid', status: 'Pending', paymentProvider: 'trybit',
          ...(txHash ? { txHash } : {}), ...(trybitCurrency ? { trybitCurrency } : {}) },
        { new: true }
    );
    if (!updated) return Order.findById(orderId); // already paid earlier
    if (updated.type === 'deposit' || updated.type === 'Deposit') {
        const settings = await Settings.findOne() || new Settings();
        let bonus = 0;
        if (updated.price >= settings.depositBonusThreshold) {
            bonus = (updated.price * settings.depositBonusPercentage) / 100;
        }
        await User.findByIdAndUpdate(updated.userId, { $inc: { credits: updated.price + bonus } });
        updated.status = 'Completed';
        await Order.findByIdAndUpdate(updated._id, { status: 'Completed' });
    }
    invalidateCache('admin_orders', 'admin_users', `user_orders_${updated.userId}`);
    await adminTelegramBot.notifyAdminsOrderEvent(updated, '💰 Payment Confirmed (Trybit)').catch(() => {});
    return updated;
}

// Checks Trybit directly (server-to-server) and settles the order if the invoice is paid.
async function syncTrybitOrder(order) {
    if (order.paymentStatus === 'Paid' || !order.trybitInvoiceId) return order;
    const inv = await trybit.getInvoice(order.trybitInvoiceId);
    if (!inv || !trybit.isPaidStatus(inv.status)) return order;
    if (inv.order_id && String(inv.order_id) !== String(order._id)) return order;
    const paidUsd = Number(inv.amount_paid_usd);
    // Test-mode invoices are confirmed without real payment, so the amount check only applies to live invoices
    if (!inv.test_mode && !isNaN(paidUsd) && paidUsd < order.price * 0.99) return order; // underpaid
    const tx = Array.isArray(inv.tx_list) ? inv.tx_list.find(Boolean) : null;
    return markOrderPaid(order._id, { txHash: tx || undefined, trybitCurrency: inv.currency && inv.currency.fullcode });
}

// Create (or reuse) a Trybit invoice for an existing unpaid order
app.post('/api/trybit/create-invoice', async (req, res) => {
    try {
        if (!trybit.isConfigured()) return res.status(503).json({ error: 'Payment gateway not configured' });
        const { orderId } = req.body;
        if (!orderId) return res.status(400).json({ error: 'orderId is required' });
        let order = await Order.findById(orderId);
        if (!order) return res.status(404).json({ error: 'Order not found' });
        if (order.paymentStatus === 'Paid') return res.json({ paid: true, order });
        if (!(order.price > 0)) return res.status(400).json({ error: 'Invalid order amount' });

        // Reuse a still-open invoice
        if (order.trybitInvoiceId && order.trybitLink) {
            try {
                const existing = await trybit.getInvoice(order.trybitInvoiceId);
                if (existing && trybit.isPaidStatus(existing.status)) {
                    order = await syncTrybitOrder(order);
                    return res.json({ paid: order.paymentStatus === 'Paid', order, link: order.trybitLink });
                }
                if (existing && existing.status === 'created') {
                    return res.json({ link: order.trybitLink, invoiceId: order.trybitInvoiceId, orderId: order._id });
                }
            } catch (e) { console.warn('[Trybit] reuse check failed:', e.message); }
        }

        const user = await User.findById(order.userId);
        const inv = await trybit.createInvoice({ amount: order.price, orderId: order._id, email: user && user.email });
        order.paymentProvider = 'trybit';
        order.trybitInvoiceId = inv.uuid;
        order.trybitLink = inv.link;
        await order.save();
        res.json({ link: inv.link, invoiceId: inv.uuid, orderId: order._id });
    } catch (err) {
        console.error('[Trybit] create-invoice', err);
        res.status(500).json({ error: err.message });
    }
});

// Poll endpoint used by the frontend while the customer pays on Trybit
app.get('/api/trybit/status/:orderId', async (req, res) => {
    try {
        let order = await Order.findById(req.params.orderId);
        if (!order) return res.status(404).json({ error: 'Order not found' });
        try { order = await syncTrybitOrder(order); } catch (e) { console.warn('[Trybit] status sync:', e.message); }
        res.json({ paid: order.paymentStatus === 'Paid', order });
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// Trybit POSTBACK (notification URL). Never trusts the payload: re-checks the invoice via the API.
app.post('/api/trybit/postback', async (req, res) => {
    try {
        console.log('[Trybit Postback Received]:', req.body);
        const { invoice_id, order_id, token } = req.body || {};
        if (!invoice_id) return res.status(200).json({ message: 'Missing invoice_id' });

        const { secret } = trybit.cfg();
        if (token && secret) {
            try { jwt.verify(String(token).trim(), secret, { algorithms: ['HS256'] }); }
            catch (e) { console.warn('[Trybit] postback JWT not verified (relying on API lookup):', e.message); }
        }

        const order = (order_id && mongoose.isValidObjectId(order_id) && await Order.findById(order_id))
            || await Order.findOne({ trybitInvoiceId: { $in: [String(invoice_id), `INV-${invoice_id}`] } });
        
        if (order) {
            await syncTrybitOrder(order);
        } else {
            console.log('[Trybit] Postback received for test or unlinked invoice:', invoice_id);
        }

        // Always return 200 OK so Trybit marks the postback as delivered successfully
        res.status(200).json({ message: 'Postback received' });
    } catch (err) {
        console.error('[Trybit] postback error:', err);
        res.status(200).json({ message: 'Postback received' });
    }
});

// Which payment flow the frontend should use (default: 'manual')
app.get('/api/payment/provider', (req, res) => {
    const isTrybit = process.env.PAYMENT_PROVIDER === 'trybit';
    res.json({ provider: isTrybit ? 'trybit' : 'manual' });
});

// Rate limiting & anti-DDoS tracking for authentication endpoints
const authRateLimits = new Map();
const checkAuthDDoSProtection = (ip, maxAttempts = 15, windowMs = 60000) => {
    const now = Date.now();
    const record = authRateLimits.get(ip) || { count: 0, resetTime: now + windowMs };
    if (now > record.resetTime) {
        record.count = 1;
        record.resetTime = now + windowMs;
    } else {
        record.count += 1;
    }
    authRateLimits.set(ip, record);
    return record.count <= maxAttempts;
};

setInterval(() => {
    const now = Date.now();
    for (const [ip, rec] of authRateLimits.entries()) {
        if (now > rec.resetTime) authRateLimits.delete(ip);
    }
}, 300000);

// Cloudflare Turnstile Verification Helper
const verifyCloudflareTurnstile = async (token, remoteIp) => {
    if (!token) return false;
    if (process.env.NODE_ENV === 'test') return true;

    try {
        let secretKey = process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
        if (!secretKey) {
            const settings = await Settings.findOne();
            secretKey = settings?.cloudflareTurnstileSecretKey || '0x4AAAAAAFb0yQfC7pfI_WtG5U0Mz7AMICM';
        }

        const formData = new URLSearchParams();
        formData.append('secret', secretKey);
        formData.append('response', token);
        if (remoteIp && remoteIp !== 'unknown') {
            formData.append('remoteip', remoteIp);
        }

        const cfRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            method: 'POST',
            body: formData,
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded'
            }
        });
        const cfData = await cfRes.json();
        if (cfData.success) {
            return true;
        } else {
            console.warn('[Cloudflare Turnstile] Verification failed:', cfData['error-codes']);
            return false;
        }
    } catch (err) {
        console.error('[Cloudflare Turnstile] Verification error:', err);
        return false;
    }
};

app.get('/api/turnstile/sitekey', (req, res) => {
    res.json({ siteKey: process.env.CLOUDFLARE_TURNSTILE_SITE_KEY || '0x4AAAAAAFb0ySx4rhyVgHkM' });
});

app.post('/api/register', async (req, res) => {
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
    if (!checkAuthDDoSProtection(clientIp, 15, 60000)) {
        return res.status(429).json({ error: 'Too many attempts. Anti-DDoS protection active. Please try again in 1 minute.' });
    }

    const { name, email, password, captchaToken } = req.body;
    
    if (!captchaToken) return res.status(400).json({ error: 'Security verification required. Please complete Cloudflare verification.' });

    const isCaptchaValid = await verifyCloudflareTurnstile(captchaToken, clientIp);
    if (!isCaptchaValid) {
        return res.status(400).json({ error: 'Cloudflare verification failed or expired. Please verify again.' });
    }
    
    try {
        const existingUser = await User.findOne({ email });
        if (existingUser) return res.status(400).json({ error: 'Email already exists' });
        
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);
        
        const newUser = new User({ name, email, password: hashedPassword });
        await newUser.save();
        invalidateCache('admin_users');
        
        const token = jwt.sign({ id: newUser._id }, process.env.JWT_SECRET || 'secret', { expiresIn: '30d' });
        
        res.json({ message: 'Registration successful!', token, user: { id: newUser._id, name: newUser.name, email: newUser.email, credits: newUser.credits, twoFactorEnabled: false, joined: newUser.createdAt } });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.post('/api/login', async (req, res) => {
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown';
    if (!checkAuthDDoSProtection(clientIp, 15, 60000)) {
        return res.status(429).json({ error: 'Too many login attempts. Anti-DDoS protection active. Please try again in 1 minute.' });
    }

    const { email, password, twoFactorCode, captchaToken } = req.body;
    if (!twoFactorCode) {
        if (!captchaToken) {
            return res.status(400).json({ error: 'Security verification required. Please complete Cloudflare verification.' });
        }
        const isCaptchaValid = await verifyCloudflareTurnstile(captchaToken, clientIp);
        if (!isCaptchaValid) {
            return res.status(400).json({ error: 'Cloudflare verification failed or expired. Please verify again.' });
        }
    }

    try {
        const user = await User.findOne({ email });
        if (!user) return res.status(400).json({ error: 'Invalid credentials' });
        
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(400).json({ error: 'Invalid credentials' });
        
        if (user.twoFactorEnabled) {
            if (!twoFactorCode) {
                return res.status(200).json({ requires2FA: true, message: '2FA authentication code required' });
            }
            const verified = speakeasy.totp.verify({
                secret: user.twoFactorSecret,
                encoding: 'base32',
                token: twoFactorCode,
                window: 1
            });
            if (!verified) {
                return res.status(400).json({ error: 'Invalid 2FA code' });
            }
        }

        const token = jwt.sign({ id: user._id, role: 'user' }, process.env.JWT_SECRET || 'secret', { expiresIn: '30d' });
        
        res.json({ token, user: { id: user._id, name: user.name, email: user.email, credits: user.credits, twoFactorEnabled: user.twoFactorEnabled || false, joined: user.createdAt } });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.post('/api/auth/forgot-password', async (req, res) => {
    try {
        const { email } = req.body;
        const user = await User.findOne({ email });
        if (!user) {
            return res.status(404).json({ error: 'User with this email does not exist.' });
        }

        const resetToken = uuidv4();
        user.resetPasswordToken = resetToken;
        user.resetPasswordExpires = Date.now() + 3600000; // 1 hour
        await user.save();

        const transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST || 'smtp.gmail.com',
            port: process.env.SMTP_PORT || 587,
            secure: false,
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS,
            },
        });

        const resetUrl = `${req.headers.origin}/reset-password?token=${resetToken}`;
        const mailOptions = {
            from: `"FTID.SHOP" <${process.env.SMTP_USER}>`,
            to: user.email,
            subject: 'Password Reset Request',
            text: `You requested a password reset. Please click the link below to reset your password:\n\n${resetUrl}\n\nIf you did not request this, please ignore this email.`,
        };

        await transporter.sendMail(mailOptions);
        res.json({ message: 'Password reset link sent to your email.' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error. Could not send email: ' + err.message });
    }
});

app.post('/api/auth/reset-password', async (req, res) => {
    try {
        const { token, newPassword } = req.body;
        const user = await User.findOne({ 
            resetPasswordToken: token,
            resetPasswordExpires: { $gt: Date.now() }
        });

        if (!user) {
            return res.status(400).json({ error: 'Password reset token is invalid or has expired.' });
        }

        user.password = await bcrypt.hash(newPassword, 10);
        user.resetPasswordToken = undefined;
        user.resetPasswordExpires = undefined;
        await user.save();

        res.json({ message: 'Password has been successfully reset. You can now login.' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error.' });
    }
});

// User Authentication Middleware
const authUser = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Access denied. No token provided.' });
    }
    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret');
        req.user = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ error: 'Invalid or expired token.' });
    }
};

// Fetch current user details
app.get('/api/user/me', authUser, async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select('-password -twoFactorSecret -tempTwoFactorSecret');
        if (!user) return res.status(404).json({ error: 'User not found' });
        res.json(user);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

// 2FA: Generate QR Code & Secret
app.post('/api/2fa/generate', authUser, async (req, res) => {
    try {
        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ error: 'User not found' });

        const secret = speakeasy.generateSecret({
            name: `FTID.SHOP (${user.email})`
        });

        user.tempTwoFactorSecret = secret.base32;
        await user.save();

        const qrCodeUrl = await QRCode.toDataURL(secret.otpauth_url);

        res.json({
            qrCode: qrCodeUrl,
            secret: secret.base32
        });
    } catch (err) {
        console.error('2FA generate error:', err);
        res.status(500).json({ error: 'Server error generating 2FA' });
    }
});

// 2FA: Verify & Enable
app.post('/api/2fa/enable', authUser, async (req, res) => {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: '2FA token required' });

    try {
        const user = await User.findById(req.user.id);
        if (!user || !user.tempTwoFactorSecret) {
            return res.status(400).json({ error: 'No active 2FA setup request found' });
        }

        const verified = speakeasy.totp.verify({
            secret: user.tempTwoFactorSecret,
            encoding: 'base32',
            token: token,
            window: 1
        });

        if (!verified) {
            return res.status(400).json({ error: 'Invalid 2FA verification code' });
        }

        user.twoFactorSecret = user.tempTwoFactorSecret;
        user.tempTwoFactorSecret = null;
        user.twoFactorEnabled = true;
        await user.save();

        res.json({
            message: '2FA Security enabled successfully!',
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                credits: user.credits,
                twoFactorEnabled: user.twoFactorEnabled,
                joined: user.createdAt
            }
        });
    } catch (err) {
        console.error('2FA enable error:', err);
        res.status(500).json({ error: 'Server error enabling 2FA' });
    }
});

// 2FA: Disable
app.post('/api/2fa/disable', authUser, async (req, res) => {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: '2FA token required to disable' });

    try {
        const user = await User.findById(req.user.id);
        if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
            return res.status(400).json({ error: '2FA is not enabled for this account' });
        }

        const verified = speakeasy.totp.verify({
            secret: user.twoFactorSecret,
            encoding: 'base32',
            token: token,
            window: 1
        });

        if (!verified) {
            return res.status(400).json({ error: 'Invalid 2FA verification code' });
        }

        user.twoFactorSecret = null;
        user.twoFactorEnabled = false;
        await user.save();

        res.json({
            message: '2FA Security disabled',
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                credits: user.credits,
                twoFactorEnabled: user.twoFactorEnabled,
                joined: user.createdAt
            }
        });
    } catch (err) {
        console.error('2FA disable error:', err);
        res.status(500).json({ error: 'Server error disabling 2FA' });
    }
});

// Admin Authentication Middleware
const authAdmin = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Access denied. No token provided.' });
    }
    const token = authHeader.split(' ')[1];
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret');
        if (decoded.role !== 'admin') {
            return res.status(403).json({ error: 'Access forbidden. Admin authorization required.' });
        }
        req.admin = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ error: 'Invalid or expired token.' });
    }
};

app.post('/api/admin/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        const admin = await Admin.findOne({ username });
        if (!admin) return res.status(400).json({ error: 'Invalid admin credentials' });
        
        const isMatch = await bcrypt.compare(password, admin.password);
        if (!isMatch) return res.status(400).json({ error: 'Invalid admin credentials' });
        
        // Generate OTP
        const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes expiration
        
        // Save in memory AND persist to MongoDB (so serverless instances always find it)
        otpStore.set(admin._id.toString(), { otp: otpCode, expiresAt: expiresAt.getTime() });
        admin.otp = otpCode;
        admin.otpExpiresAt = expiresAt;
        await admin.save();
        
        const settings = await Settings.findOne();
        const destinationEmail = settings?.adminEmail || process.env.ADMIN_EMAIL || "vishalgiri0044@gmail.com";
        
        if (process.env.MAILTRAP_TOKEN) {
            const client = new MailtrapClient({ token: process.env.MAILTRAP_TOKEN });
            await client.send({
                from: { email: "hello@demomailtrap.co", name: "ArpanFtid Admin" },
                to: [{ email: destinationEmail }],
                subject: "Admin Login OTP Code",
                text: `Your 2-step verification code is: ${otpCode}`,
                html: `<b>Your 2-step verification code is: ${otpCode}</b>`,
                category: "Admin OTP",
            });
            console.log("OTP sent via Mailtrap to", destinationEmail);
        } else {
            if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
                throw new Error("SMTP credentials (SMTP_USER / SMTP_PASS) not configured!");
            }
            
            const transporter = nodemailer.createTransport({
                host: process.env.SMTP_HOST || 'smtp.gmail.com',
                port: process.env.SMTP_PORT || 587,
                secure: false,
                auth: {
                    user: process.env.SMTP_USER,
                    pass: process.env.SMTP_PASS
                }
            });
            
            let info = await transporter.sendMail({
                from: `"ArpanFtid Admin" <${process.env.SMTP_USER}>`,
                to: destinationEmail,
                subject: "Admin Login OTP Code",
                text: `Your 2-step verification code is: ${otpCode}`,
                html: `<b>Your 2-step verification code is: ${otpCode}</b>`,
            });
            
            console.log("OTP sent. Message ID:", info.messageId);
        }

        res.json({ step: '2FA_REQUIRED', adminId: admin._id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error sending OTP: ' + err.message });
    }
});

app.post('/api/admin/verify-2fa', async (req, res) => {
    const { adminId, otp } = req.body;
    try {
        if (!adminId || !otp) return res.status(400).json({ error: 'Missing adminId or otp' });
        
        const cleanOtp = String(otp).trim();
        const admin = await Admin.findById(adminId);
        if (!admin) return res.status(400).json({ error: 'Admin not found' });

        const store = otpStore.get(adminId);
        let isValid = false;

        // Check memory store
        if (store && store.otp === cleanOtp && Date.now() <= store.expiresAt) {
            isValid = true;
        }

        // Fallback to database store (for serverless cold starts / different instances)
        if (!isValid && admin.otp && admin.otp === cleanOtp && admin.otpExpiresAt && new Date() <= new Date(admin.otpExpiresAt)) {
            isValid = true;
        }
        
        if (!isValid) {
            return res.status(400).json({ error: 'OTP expired or invalid' });
        }
        
        // OTP valid, clear stored OTP and issue token
        otpStore.delete(adminId);
        admin.otp = null;
        admin.otpExpiresAt = null;
        await admin.save();
        
        const token = jwt.sign({ id: admin._id, role: 'admin' }, process.env.JWT_SECRET || 'secret', { expiresIn: '30d' });
        res.json({ token, admin: { id: admin._id, username: admin.username } });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error' });
    }
});

// Admin change password endpoint (Protected)
app.put('/api/admin/change-password', authAdmin, async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
        return res.status(400).json({ error: 'Current password and new password are required' });
    }
    if (newPassword.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long' });
    }
    try {
        let admin;
        if (req.admin && req.admin.id) {
            admin = await Admin.findById(req.admin.id);
        }
        if (!admin) {
            admin = await Admin.findOne({ username: 'admin' });
        }
        if (!admin) {
            admin = await Admin.findOne();
        }
        
        if (!admin) {
            console.error('[ChangePassword] Admin user not found in database.');
            return res.status(404).json({ error: 'Admin user not found' });
        }

        console.log(`[ChangePassword] Attempting password update for admin: ${admin.username}`);

        const isMatch = await bcrypt.compare(currentPassword, admin.password);
        if (!isMatch) {
            console.warn(`[ChangePassword] Password mismatch for admin: ${admin.username}`);
            return res.status(400).json({ error: 'Current password is incorrect' });
        }

        const salt = await bcrypt.genSalt(10);
        admin.password = await bcrypt.hash(newPassword, salt);
        await admin.save();

        console.log(`[ChangePassword] Admin password updated successfully for ${admin.username}`);
        res.json({ message: 'Admin password updated successfully!' });
    } catch (err) {
        console.error('Change password error:', err);
        res.status(500).json({ error: 'Server error updating password' });
    }
});

// Admin endpoints (Protected)
app.get('/api/admin/users', authAdmin, async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const forceRefresh = req.query.refresh === '1';
        if (!forceRefresh) {
            const cached = getCache('admin_users');
            if (cached) return res.json(cached);
        }
        const users = await User.find()
            .select('-password -twoFactorSecret -tempTwoFactorSecret -resetPasswordToken -resetPasswordExpires')
            .sort({ createdAt: -1 })
            .lean();
        setCache('admin_users', users, 20000);
        res.json(users);
    } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

function stripOrderFileData(orders) {
    return orders.map(o => {
        let lightFileData = null;
        if (Array.isArray(o.fileData) && o.fileData.length > 0) {
            lightFileData = o.fileData.map(f => ({
                filename: f?.filename || 'attachment',
                mimeType: f?.mimeType || '',
                hasFile: true
            }));
        } else if (o.fileData && typeof o.fileData === 'object' && !Array.isArray(o.fileData)) {
            lightFileData = {
                filename: o.fileData.filename || 'attachment',
                mimeType: o.fileData.mimeType || '',
                hasFile: true
            };
        }
        return { ...o, fileData: lightFileData };
    });
}

app.get('/api/admin/orders', authAdmin, async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const forceRefresh = req.query.refresh === '1';
        if (!forceRefresh) {
            const cached = getCache('admin_orders');
            if (cached) return res.json(cached);
        }

        // Exclude heavy base64 fileData.data at MongoDB level so Atlas transfer & Vercel response stay ~200KB instead of 57MB+
        const orders = await Order.find({}, { 'fileData.data': 0 })
            .populate('userId', 'name email')
            .sort({ createdAt: -1 })
            .lean();

        const lightweightOrders = stripOrderFileData(orders);

        setCache('admin_orders', lightweightOrders, 20000);
        res.json(lightweightOrders);
    } catch (err) {
        console.error('Admin get orders error:', err);
        res.status(500).json({ error: 'Server error: ' + err.message });
    }
});

app.get('/api/admin/order/:id/file', authAdmin, async (req, res) => {
    try {
        const order = await Order.findById(req.params.id).select('fileData').lean();
        if (!order) return res.status(404).json({ error: 'Order not found' });
        res.json({ fileData: order.fileData });
    } catch (err) {
        console.error('Admin get order file error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.put('/api/admin/order/:id/status', authAdmin, async (req, res) => {
    try {
        const updateData = {};
        if (req.body.status !== undefined) updateData.status = req.body.status;
        if (req.body.paymentStatus !== undefined) updateData.paymentStatus = req.body.paymentStatus;
        if (req.body.paymentCurrency !== undefined) updateData.paymentCurrency = req.body.paymentCurrency;
        
        const order = await Order.findByIdAndUpdate(req.params.id, updateData, { new: true });
        invalidateCache('admin_orders', order ? `user_orders_${order.userId}` : '');
        res.json(order);
    } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

app.delete('/api/admin/order/:id', authAdmin, async (req, res) => {
    try {
        const deletedOrder = await Order.findByIdAndDelete(req.params.id);
        if (!deletedOrder) return res.status(404).json({ error: 'Order not found' });
        invalidateCache('admin_orders', `user_orders_${deletedOrder.userId}`);
        res.json({ message: 'Order deleted successfully', id: req.params.id });
    } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

// ─── Product Management Endpoints ─────────────────────────────────────────────
// Public endpoint to fetch active store catalog for users
app.get('/api/products', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        const cached = getCache('public_products');
        if (cached) return res.json(cached);
        const products = await Product.find({ active: true }).sort({ category: 1, courier: 1, name: 1 }).lean();
        setCache('public_products', products, 60000);
        res.json(products);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error fetching products' });
    }
});

// ─── Settings Endpoints ─────────────────────────────────────────────────────
app.get('/api/settings', async (req, res) => {
    try {
        const forceRefresh = req.query.refresh === '1';
        if (!forceRefresh) {
            const cached = getCache('public_settings');
            if (cached) return res.json(cached);
        }
        let settings = await Settings.findOne().lean();
        if (!settings) {
            const created = await Settings.create({});
            settings = created.toObject();
        }
        const doc = { ...settings };
        if (doc.enableBTC === undefined) doc.enableBTC = true;
        if (doc.enableLTC === undefined) doc.enableLTC = true;
        if (doc.enableUSDT_TRC20 === undefined) doc.enableUSDT_TRC20 = false;
        if (doc.enableSOL === undefined) doc.enableSOL = false;
        if (doc.enableETH === undefined) doc.enableETH = false;
        if (doc.enableTON === undefined) doc.enableTON = false;
        if (doc.enableTelegramStars === undefined) doc.enableTelegramStars = true;
        if (doc.telegramStarsRate === undefined) doc.telegramStarsRate = 90;
        if (doc.telegramBotUsername === undefined) doc.telegramBotUsername = 'Shopstarsh1_bot';
        
        // Security: Never leak full bot tokens to the public API
        doc.hasTelegramBotToken = !!(doc.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
        delete doc.telegramBotToken;
        doc.hasAdminTelegramBotToken = !!(doc.adminTelegramBotToken || process.env.ADMIN_TELEGRAM_BOT_TOKEN);
        delete doc.adminTelegramBotToken;

        setCache('public_settings', doc, 60000);
        res.json(doc);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error fetching settings' });
    }
});

app.put('/api/admin/settings', authAdmin, async (req, res) => {
    try {
        const updateData = { ...req.body };
        // Don't overwrite existing tokens if admin leaves them empty
        if (!updateData.telegramBotToken || updateData.telegramBotToken.trim() === '') {
            delete updateData.telegramBotToken;
        }
        if (!updateData.adminTelegramBotToken || updateData.adminTelegramBotToken.trim() === '') {
            delete updateData.adminTelegramBotToken;
        }
        const settings = await Settings.findOneAndUpdate({}, updateData, { new: true, upsert: true });
        if (telegramBot && telegramBot.reloadConfig) {
            telegramBot.reloadConfig();
        }
        const safeSettings = settings.toObject ? settings.toObject() : { ...settings };
        safeSettings.hasTelegramBotToken = !!(safeSettings.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
        delete safeSettings.telegramBotToken;
        safeSettings.hasAdminTelegramBotToken = !!(safeSettings.adminTelegramBotToken || process.env.ADMIN_TELEGRAM_BOT_TOKEN);
        delete safeSettings.adminTelegramBotToken;
        invalidateCache('public_settings');
        res.json(safeSettings);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error updating settings' });
    }
});

app.put('/api/admin/users/:id/balance', authAdmin, async (req, res) => {
    try {
        const { action, amount } = req.body;
        const user = await User.findById(req.params.id);
        if (!user) return res.status(404).json({ error: 'User not found' });
        
        if (action === 'add') {
            user.credits += Number(amount);
        } else if (action === 'cut') {
            user.credits -= Number(amount);
            if (user.credits < 0) user.credits = 0;
        }
        await user.save();
        invalidateCache('admin_users');
        res.json(user);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error updating balance' });
    }
});

// Admin endpoints (Protected)
app.get('/api/admin/products', authAdmin, async (req, res) => {
    try {
        const forceRefresh = req.query.refresh === '1';
        if (!forceRefresh) {
            const cached = getCache('admin_products');
            if (cached) return res.json(cached);
        }
        const products = await Product.find().sort({ createdAt: -1 }).lean();
        setCache('admin_products', products, 60000);
        res.json(products);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error fetching products' });
    }
});

app.post('/api/admin/products', authAdmin, async (req, res) => {
    try {
        const { category, courier, name, price, desc, badge, badgeColor, active } = req.body;
        if (!category || !courier || !name || price === undefined) {
            return res.status(400).json({ error: 'Category, courier, name, and price are required' });
        }
        const newProduct = new Product({
            category,
            courier,
            name,
            price: Number(price),
            desc: desc || '',
            badge: badge || null,
            badgeColor: badgeColor || '#d9534f',
            active: active !== undefined ? active : true
        });
        await newProduct.save();
        invalidateCache('admin_products', 'public_products');
        res.json(newProduct);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error creating product' });
    }
});

app.put('/api/admin/products/:id', authAdmin, async (req, res) => {
    try {
        const updated = await Product.findByIdAndUpdate(req.params.id, req.body, { new: true });
        if (!updated) return res.status(404).json({ error: 'Product not found' });
        invalidateCache('admin_products', 'public_products');
        res.json(updated);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error updating product' });
    }
});

app.delete('/api/admin/products/:id', authAdmin, async (req, res) => {
    try {
        const deleted = await Product.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ error: 'Product not found' });
        invalidateCache('admin_products', 'public_products');
        res.json({ message: 'Product deleted successfully', id: req.params.id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server error deleting product' });
    }
});

// ─── Helper: Unique random cents discriminator for foolproof matching ─────────
async function getUniqueOrderPrice(basePrice) {
    const minCents = 2;
    const maxCents = 89;
    const num = Number(basePrice);
    if (isNaN(num) || num <= 0) return 15;
    if (num < 1) return num; // NEVER alter micro amounts under $1
    const base = Math.floor(num);

    try {
        const activeOrders = await Order.find({
            paymentStatus: 'Pending Payment',
            price: { $gte: base, $lt: base + 1 }
        }).select('price');

        const usedCents = new Set(activeOrders.map(o => Math.round((o.price - base) * 100)));

        for (let attempt = 0; attempt < 50; attempt++) {
            const cent = Math.floor(Math.random() * (maxCents - minCents + 1)) + minCents;
            if (!usedCents.has(cent)) {
                return Number((base + cent / 100).toFixed(2));
            }
        }
    } catch (err) {
        console.error('[UniquePrice] Error querying active orders:', err.message);
    }
    const fallbackCent = ((Date.now() % 80) + 10) / 100;
    return Number((base + fallbackCent).toFixed(2));
}

// User Order endpoints
app.post('/api/orders', async (req, res) => {
    try {
        const { paymentCurrency, paymentMethod, price, userId, type, expectedCrypto } = req.body;
        const orderData = { ...req.body };
        
        // Ensure small unique random cents ONLY for whole dollar crypto payments >= $1
        // Never scramble micro amounts (< $1) or Telegram Stars payments
        const isCryptoOrDeposit = (paymentMethod === 'Crypto' || type === 'deposit' || type === 'Deposit');
        if (isCryptoOrDeposit && paymentCurrency !== 'TELEGRAM_STARS') {
            const currentPrice = Number(orderData.price);
            if (!isNaN(currentPrice) && currentPrice >= 1 && (Number.isInteger(currentPrice) || (currentPrice * 100) % 1 === 0)) {
                orderData.price = await getUniqueOrderPrice(currentPrice);
            }
        }

        if (expectedCrypto) {
            orderData.expectedCrypto = Number(expectedCrypto);
        }

        // If user pays with wallet balance
        let remainingCredits = null;
        if (paymentMethod === 'Wallet Balance' && type !== 'deposit' && type !== 'Deposit') {
            const user = await User.findOneAndUpdate(
                { _id: userId, credits: { $gte: price } },
                { $inc: { credits: -price } },
                { new: true }
            );
            
            if (!user) {
                const existingUser = await User.findById(userId);
                if (!existingUser) return res.status(404).json({ error: 'User not found' });
                return res.status(400).json({ error: 'Insufficient wallet balance.' });
            }
            
            remainingCredits = user.credits;
            orderData.paymentStatus = 'Paid';
            orderData.status = 'Pending';
        } else if (paymentCurrency) {
            const walletAddresses = await getWalletAddresses();
            if (walletAddresses[paymentCurrency]) {
                // Attach the real wallet address for the chosen currency
                orderData.paymentAddress = walletAddresses[paymentCurrency];
            }
        }
        
        const newOrder = new Order(orderData);
        await newOrder.save();
        invalidateCache('admin_orders', 'admin_users', `user_orders_${newOrder.userId}`);
        await adminTelegramBot.notifyAdminsOrderEvent(
            newOrder,
            newOrder.paymentStatus === 'Paid' ? '✅ New Paid Order (Wallet)' : '📦 New Order Created'
        ).catch(() => {});
        const responseData = newOrder.toObject();
        if (remainingCredits !== null) {
            responseData.remainingCredits = remainingCredits;
        }
        res.json(responseData);
    } catch (err) { 
        console.error(err);
        res.status(500).json({ error: 'Server error: ' + err.message }); 
    }
});

app.put('/api/orders/:orderId/currency', async (req, res) => {
    try {
        const { paymentCurrency, expectedCrypto } = req.body;
        const walletAddresses = await getWalletAddresses();
        const address = walletAddresses[paymentCurrency];
        if (!address) return res.status(400).json({ error: 'Unsupported currency' });
        
        const updateFields = { paymentCurrency, paymentAddress: address };
        if (expectedCrypto) updateFields.expectedCrypto = Number(expectedCrypto);

        const updated = await Order.findByIdAndUpdate(
            req.params.orderId,
            updateFields,
            { new: true }
        );
        if (updated) invalidateCache('admin_orders', `user_orders_${updated.userId}`);
        res.json(updated);
    } catch (err) {
        res.status(500).json({ error: 'Server error' });
    }
});

app.get('/api/orders/:userId', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const { userId } = req.params;
        if (!mongoose.isValidObjectId(userId)) {
            return res.status(400).json({ error: 'Invalid user ID' });
        }
        const cacheKey = `user_orders_${userId}`;
        if (req.query.refresh !== '1') {
            const cached = getCache(cacheKey);
            if (cached) return res.json(cached);
        }
        // Exclude heavy base64 fileData.data so users with many attachments don't hit Vercel's 4.5MB limit
        const orders = await Order.find({ userId }, { 'fileData.data': 0 })
            .sort({ createdAt: -1 })
            .lean();
        const lightweight = stripOrderFileData(orders);
        setCache(cacheKey, lightweight, 15000);
        res.json(lightweight);
    } catch (err) {
        console.error('Get user orders error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

app.get('/api/orders/:orderId/file', authUser, async (req, res) => {
    try {
        const { orderId } = req.params;
        if (!mongoose.isValidObjectId(orderId)) {
            return res.status(400).json({ error: 'Invalid order ID' });
        }
        const order = await Order.findById(orderId).select('userId fileData').lean();
        if (!order) return res.status(404).json({ error: 'Order not found' });
        if (String(order.userId) !== String(req.user.id)) {
            return res.status(403).json({ error: 'Access denied' });
        }
        res.json({ fileData: order.fileData });
    } catch (err) {
        console.error('Get user order file error:', err);
        res.status(500).json({ error: 'Server error' });
    }
});

// ─── Payment verification endpoints ──────────────────────────────────────────

// GET live exchange rate for selected cryptocurrency
app.get('/api/payment/rate/:currency', async (req, res) => {
    try {
        const { currency } = req.params;
        const rate = await getCoinRate(currency);
        if (!rate || !rate.priceUSD) {
            return res.status(404).json({ error: 'Rate unavailable for ' + currency });
        }
        res.json(rate);
    } catch (err) {
        res.status(500).json({ error: 'Server error fetching rate' });
    }
});

// GET unique price with small random cents for 100% foolproof instant auto-matching
app.get('/api/payment/unique-price', async (req, res) => {
    try {
        const base = parseFloat(req.query.base) || 15;
        const price = await getUniqueOrderPrice(base);
        res.json({ price, base });
    } catch (err) {
        res.status(500).json({ error: 'Server error generating price' });
    }
});

// GET wallet address for selected currency
app.get('/api/payment/address/:currency', async (req, res) => {
    const { currency } = req.params;
    const walletAddresses = await getWalletAddresses();
    const address = walletAddresses[currency];
    if (!address) return res.status(404).json({ error: 'Currency not supported or wallet not configured' });
    res.json({ currency, address });
});

// Check if a payment was received on an address WITHOUT an existing order (pre-order verification)
app.post('/api/verify-payment/check', async (req, res) => {
    try {
        const { currency, address, amount, expectedCrypto } = req.body;
        if (!currency || !address || !amount) {
            return res.status(400).json({ error: 'currency, address, and amount are required' });
        }
        const result = await verifyPayment(currency, address, Number(amount), expectedCrypto ? Number(expectedCrypto) : null);
        
        if (result.verified && result.txHash) {
             const existingOrder = await Order.findOne({ txHash: result.txHash });
             if (existingOrder) {
                  return res.json({ verified: false, message: 'Transaction already claimed by another order.' });
             }
        }
        
        res.json({ verified: result.verified, txHash: result.txHash || null });
    } catch (err) {
        console.error('[PreCheck]', err);
        res.status(500).json({ error: 'Verification error' });
    }
});

// Manually trigger payment check for a specific order
app.post('/api/verify-payment/:orderId', async (req, res) => {
    try {
        const order = await Order.findById(req.params.orderId);
        if (!order) return res.status(404).json({ error: 'Order not found' });
        if (order.paymentStatus === 'Paid') return res.json({ verified: true, order });
        if (!order.paymentCurrency || !order.paymentAddress) {
            return res.status(400).json({ error: 'Order has no payment currency/address set' });
        }

        const result = await verifyPayment(order.paymentCurrency, order.paymentAddress, order.price, order.expectedCrypto);
        
        await Order.findByIdAndUpdate(order._id, {
            $inc: { verificationAttempts: 1 },
            lastChecked: new Date()
        });

        if (result.verified) {
            if (result.txHash) {
                const existingOrder = await Order.findOne({ txHash: result.txHash, _id: { $ne: order._id } });
                if (existingOrder) {
                    return res.json({ verified: false, order, message: 'Transaction already claimed by another order' });
                }
            }

            const updated = await Order.findByIdAndUpdate(
                order._id,
                { paymentStatus: 'Paid', status: 'Pending', txHash: result.txHash },
                { new: true }
            );
            
            // Deposit Auto-Processing: credits user with the full unique amount (including cents)
            if (updated.type === 'deposit' || updated.type === 'Deposit') {
                const settings = await Settings.findOne() || new Settings();
                let bonus = 0;
                if (updated.price >= settings.depositBonusThreshold) {
                    bonus = (updated.price * settings.depositBonusPercentage) / 100;
                }
                const totalAmount = updated.price + bonus;
                await User.findByIdAndUpdate(updated.userId, { $inc: { credits: totalAmount } });
                await Order.findByIdAndUpdate(updated._id, { status: 'Completed' });
                updated.status = 'Completed';
            }

            invalidateCache('admin_orders', 'admin_users', `user_orders_${updated.userId}`);
            await adminTelegramBot.notifyAdminsOrderEvent(updated, '💰 Crypto Payment Verified').catch(() => {});
            return res.json({ verified: true, order: updated, txHash: result.txHash });
        }

        res.json({ verified: false, order, message: 'Payment not detected yet' });
    } catch (err) {
        console.error('[VerifyPayment]', err);
        res.status(500).json({ error: 'Verification error' });
    }
});

// ─── Telegram Stars Payment Endpoints ──────────────────────────────────────────

// Create Telegram Stars invoice link for an order
app.post('/api/payment/telegram-stars-invoice', async (req, res) => {
    try {
        const { orderId, priceUSD, title, description, userId } = req.body;
        
        let targetOrder = null;
        let finalPrice = priceUSD;
        let finalTitle = title;
        let finalDesc = description;
        let finalUserId = userId;

        if (orderId) {
            targetOrder = await Order.findById(orderId);
            if (!targetOrder) {
                return res.status(404).json({ error: 'Order not found' });
            }
            if (targetOrder.paymentStatus === 'Paid') {
                return res.json({ paid: true, order: targetOrder });
            }
            finalPrice = targetOrder.price;
            finalTitle = targetOrder.name ? `Order #${targetOrder._id.toString().slice(-6)} - ${targetOrder.name}` : `FT!d Order #${targetOrder._id.toString().slice(-6)}`;
            finalDesc = `Payment of ${Math.round(finalPrice * 90)} Stars ($${finalPrice.toFixed(2)} USD)`;
            finalUserId = targetOrder.userId;
        }

        if (!finalPrice || finalPrice <= 0) {
            return res.status(400).json({ error: 'Valid price is required' });
        }

        const effectiveOrderId = targetOrder ? targetOrder._id.toString() : (orderId || `temp_${Date.now()}`);

        const result = await telegramBot.createStarsInvoice({
            orderId: effectiveOrderId,
            title: finalTitle || 'FT!d Shop Order',
            description: finalDesc || `Payment for order (${finalPrice.toFixed(2)} USD)`,
            priceUSD: finalPrice,
            userId: finalUserId
        });

        if (!result.success) {
            return res.status(400).json({ error: result.error || 'Failed to create Telegram Stars invoice' });
        }

        if (targetOrder) {
            targetOrder.telegramInvoiceLink = result.invoiceLink;
            targetOrder.telegramStarsAmount = result.starsAmount;
            targetOrder.paymentCurrency = 'TELEGRAM_STARS';
            await targetOrder.save();
        }

        res.json({
            success: true,
            invoiceLink: result.invoiceLink,
            starsAmount: result.starsAmount,
            starsRate: result.starsRate,
            orderId: effectiveOrderId,
            priceUSD: finalPrice
        });
    } catch (err) {
        console.error('[StarsInvoice] Error:', err);
        res.status(500).json({ error: 'Server error generating Stars invoice' });
    }
});

// Telegram Bot Webhook endpoint (for webhook mode / serverless)
app.post('/api/telegram-webhook', async (req, res) => {
    try {
        await telegramBot.processUpdate(req.body);
        res.sendStatus(200);
    } catch (err) {
        console.error('[TelegramWebhook] Error:', err);
        res.sendStatus(500);
    }
});

// Admin Panel Telegram Bot Webhook endpoint (for Vercel serverless)
app.post('/api/admin-bot-webhook', async (req, res) => {
    try {
        const { secretToken } = await adminTelegramBot.getAdminBotConfig();
        const incomingSecret = req.headers['x-telegram-bot-api-secret-token'];
        if (secretToken && incomingSecret !== secretToken) {
            return res.sendStatus(403);
        }
        await adminTelegramBot.processUpdate(req.body, { invalidateCache });
        res.sendStatus(200);
    } catch (err) {
        console.error('[AdminTelegramWebhook] Error:', err);
        res.sendStatus(200); // Always ack 200 to prevent Telegram retry loops
    }
});

// Protected endpoint to configure/inspect the Admin Telegram Bot webhook URL
app.post('/api/admin/telegram-admin-bot/setup-webhook', authAdmin, async (req, res) => {
    try {
        const { token, secretToken } = await adminTelegramBot.getAdminBotConfig();
        if (!token) return res.status(400).json({ error: 'Admin Telegram bot token not configured' });
        const host = req.headers['x-forwarded-host'] || req.headers.host;
        const proto = req.headers['x-forwarded-proto'] || 'https';
        const webhookUrl = req.body?.webhookUrl || `${proto}://${host}/api/admin-bot-webhook`;
        const result = await adminTelegramBot.telegramApi(token, 'setWebhook', {
            url: webhookUrl,
            secret_token: secretToken,
            allowed_updates: ['message', 'callback_query']
        });
        res.json({ webhookUrl, result });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get payment status for an order
app.get('/api/payment-status/:orderId', async (req, res) => {
    try {
        const order = await Order.findById(req.params.orderId).select('paymentStatus status txHash paymentCurrency paymentAddress price expectedCrypto');
        if (!order) return res.status(404).json({ error: 'Order not found' });
        res.json(order);
    } catch (err) { res.status(500).json({ error: 'Server error' }); }
});

// ─── Background auto-polling job (every 60 seconds) ──────────────────────────
async function runPaymentPoller() {
    try {
        if (!isConnected) return;
        const pendingOrders = await Order.find({
            paymentStatus: 'Pending Payment',
            paymentCurrency: { $ne: null },
            paymentAddress: { $ne: null },
            verificationAttempts: { $lt: 30 } // stop after 30 attempts (~30 min)
        });

        if (pendingOrders.length === 0) return;
        console.log(`[Poller] Checking ${pendingOrders.length} pending payment(s)...`);

        for (const order of pendingOrders) {
            const result = await verifyPayment(order.paymentCurrency, order.paymentAddress, order.price, order.expectedCrypto);
            await Order.findByIdAndUpdate(order._id, {
                $inc: { verificationAttempts: 1 },
                lastChecked: new Date()
            });

            if (result.verified) {
                if (result.txHash) {
                    const existing = await Order.findOne({ txHash: result.txHash, _id: { $ne: order._id } });
                    if (existing) {
                        console.log(`[Poller] TX ${result.txHash} already claimed by order ${existing._id}`);
                        continue;
                    }
                }

                const updated = await Order.findByIdAndUpdate(order._id, {
                    paymentStatus: 'Paid',
                    status: 'Pending',
                    txHash: result.txHash
                }, { new: true });
                
                // Deposit Auto-Processing: credits user with the full unique amount (including cents)
                if (updated.type === 'deposit' || updated.type === 'Deposit') {
                    const settings = await Settings.findOne() || new Settings();
                    let bonus = 0;
                    if (updated.price >= settings.depositBonusThreshold) {
                        bonus = (updated.price * settings.depositBonusPercentage) / 100;
                    }
                    const totalAmount = updated.price + bonus;
                    await User.findByIdAndUpdate(updated.userId, { $inc: { credits: totalAmount } });
                    await Order.findByIdAndUpdate(updated._id, { status: 'Completed' });
                }

                console.log(`[Poller] ✅ Payment confirmed for order ${order._id} | TX: ${result.txHash}`);
            }
        }
    } catch (err) {
        console.error('[Poller] Error:', err.message);
    }
}

// Start polling & Telegram bot in non-serverless environments
if (process.env.NODE_ENV !== 'production' || !process.env.VERCEL) {
    setInterval(runPaymentPoller, 60 * 1000); // every 60 seconds
    console.log('[Poller] Payment auto-verification job started (60s interval)');
    telegramBot.start();
    adminTelegramBot.start({ invalidateCache });
}

if (process.env.NODE_ENV !== 'production' || !process.env.VERCEL) {
    app.listen(PORT, () => { console.log(`Server running on http://localhost:${PORT}`); });
}

module.exports = app;
