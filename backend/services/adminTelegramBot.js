const https = require('https');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Order = require('../models/Order');
const User = require('../models/User');
const Product = require('../models/Product');
const Settings = require('../models/Settings');

// ─── Config & Webhook Secret Helpers ──────────────────────────────────────────
async function getAdminBotConfig() {
    let settings = null;
    try {
        settings = await Settings.findOne().lean();
    } catch {
        // Ignore DB lookup errors if called before DB ready
    }

    const token = (process.env.ADMIN_TELEGRAM_BOT_TOKEN || settings?.adminTelegramBotToken || '').trim();
    const rawIds = (process.env.ADMIN_TELEGRAM_IDS || settings?.adminTelegramIds || '').trim();
    const adminIds = rawIds
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);

    const secretToken = token
        ? crypto.createHash('sha256').update(`admin-bot:${token}`).digest('hex').slice(0, 32)
        : '';

    return { token, adminIds, secretToken };
}

function isAuthorizedAdmin(fromId, adminIds) {
    if (!fromId || !Array.isArray(adminIds) || adminIds.length === 0) return false;
    return adminIds.includes(String(fromId));
}

// ─── Telegram HTTP Helpers (Zero external dependencies) ─────────────────────────
function telegramApi(token, method, data = {}, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
        const postData = JSON.stringify(data);
        const options = {
            hostname: 'api.telegram.org',
            port: 443,
            path: `/bot${token}/${method}`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(postData),
                'User-Agent': 'ParcelHub-AdminBot/1.0'
            },
            timeout: timeoutMs
        };

        const req = https.request(options, (res) => {
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => {
                try {
                    resolve(JSON.parse(body));
                } catch {
                    resolve({ ok: false, error: body });
                }
            });
        });

        req.on('error', reject);
        req.on('timeout', () => req.destroy(new Error(`Telegram API timeout on ${method}`)));
        req.write(postData);
        req.end();
    });
}

function telegramSendDocument(token, chatId, filename, mimeType, buffer, caption = '') {
    return new Promise((resolve, reject) => {
        const boundary = '----ParcelHubBoundary' + crypto.randomBytes(8).toString('hex');
        const parts = [];

        const pushField = (name, val) => {
            parts.push(Buffer.from(
                `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${val}\r\n`
            ));
        };

        pushField('chat_id', String(chatId));
        if (caption) pushField('caption', caption.slice(0, 1024));

        const safeName = (filename || 'attachment.bin').replace(/["\r\n]/g, '_');
        parts.push(Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="document"; filename="${safeName}"\r\nContent-Type: ${mimeType || 'application/octet-stream'}\r\n\r\n`
        ));
        parts.push(buffer);
        parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));

        const body = Buffer.concat(parts);
        const req = https.request({
            hostname: 'api.telegram.org',
            port: 443,
            path: `/bot${token}/sendDocument`,
            method: 'POST',
            headers: {
                'Content-Type': `multipart/form-data; boundary=${boundary}`,
                'Content-Length': body.length,
                'User-Agent': 'ParcelHub-AdminBot/1.0'
            },
            timeout: 25000
        }, (res) => {
            let resBody = '';
            res.on('data', chunk => { resBody += chunk; });
            res.on('end', () => {
                try {
                    resolve(JSON.parse(resBody));
                } catch {
                    resolve({ ok: false, error: resBody });
                }
            });
        });

        req.on('error', reject);
        req.on('timeout', () => req.destroy(new Error('Telegram sendDocument timeout')));
        req.write(body);
        req.end();
    });
}

// ─── Formatting Helpers ───────────────────────────────────────────────────────
function escHtml(val) {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function fmtMoney(n) {
    return '$' + (Number(n) || 0).toFixed(2).replace(/\.00$/, '');
}

function fmtDate(d) {
    if (!d) return 'N/A';
    return new Date(d).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function parseDataUrl(dataUrl, fallbackMime = 'application/octet-stream') {
    if (!dataUrl || typeof dataUrl !== 'string') return null;
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
    if (match) {
        return { mimeType: match[1] || fallbackMime, buffer: Buffer.from(match[2], 'base64') };
    }
    return { mimeType: fallbackMime, buffer: Buffer.from(dataUrl, 'base64') };
}

async function sendOrEdit(token, chatId, messageId, text, replyMarkup) {
    const payload = {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {})
    };
    if (messageId) {
        const res = await telegramApi(token, 'editMessageText', { ...payload, message_id: messageId });
        if (res && res.ok) return res;
        // Fallback if message is unchanged or cannot be edited
        if (res && res.description && res.description.includes('message is not modified')) return res;
    }
    return telegramApi(token, 'sendMessage', payload);
}

// ─── Views ────────────────────────────────────────────────────────────────────
function mainMenuKeyboard() {
    return {
        inline_keyboard: [
            [{ text: '📊 Dashboard Overview', callback_data: 'adm:overview' }],
            [
                { text: '📦 All Orders', callback_data: 'adm:orders:all:0' },
                { text: '⏳ Pending Orders', callback_data: 'adm:orders:pending:0' }
            ],
            [
                { text: '💰 Transactions', callback_data: 'adm:tx:0' },
                { text: '👥 Manage Users', callback_data: 'adm:users:0' }
            ],
            [
                { text: '🏷️ Products & Pricing', callback_data: 'adm:prods:0' },
                { text: '⚙️ Settings', callback_data: 'adm:settings' }
            ],
            [
                { text: '🔍 Search Orders', callback_data: 'adm:search_orders' },
                { text: '🔍 Search Users', callback_data: 'adm:search_users' }
            ]
        ]
    };
}

async function renderMainMenu(token, chatId, messageId) {
    const text =
        `🛠 <b>ParcelHub Admin Panel</b>\n` +
        `Select a section below or use quick commands:\n` +
        `• /stats — Overview\n` +
        `• /orders — Recent orders\n` +
        `• /search <code>&lt;email/track/id&gt;</code> — Search orders\n` +
        `• /user <code>&lt;email/name&gt;</code> — Search users`;
    await sendOrEdit(token, chatId, messageId, text, mainMenuKeyboard());
}

async function renderOverview(token, chatId, messageId) {
    const [totalOrders, pendingOrders, processingOrders, paidAgg, userCount, productCount] = await Promise.all([
        Order.countDocuments(),
        Order.countDocuments({ status: 'Pending' }),
        Order.countDocuments({ status: 'Processing' }),
        Order.aggregate([
            { $match: { paymentStatus: 'Paid' } },
            { $group: { _id: null, total: { $sum: '$price' }, count: { $sum: 1 } } }
        ]),
        User.countDocuments(),
        Product.countDocuments()
    ]);

    const paidRevenue = paidAgg[0]?.total || 0;
    const paidCount = paidAgg[0]?.count || 0;

    const text =
        `📊 <b>Dashboard Overview</b>\n\n` +
        `💵 <b>Total Revenue (Paid):</b> $${paidRevenue.toFixed(2)}\n` +
        `✅ <b>Paid Orders:</b> ${paidCount}\n` +
        `📦 <b>Total Orders:</b> ${totalOrders}\n` +
        `⏳ <b>Pending Action:</b> ${pendingOrders} Pending | ${processingOrders} Processing\n` +
        `👥 <b>Registered Users:</b> ${userCount}\n` +
        `🏷️ <b>Catalog Products:</b> ${productCount}`;

    await sendOrEdit(token, chatId, messageId, text, {
        inline_keyboard: [
            [
                { text: '📦 View Orders', callback_data: 'adm:orders:all:0' },
                { text: '⏳ Pending', callback_data: 'adm:orders:pending:0' }
            ],
            [
                { text: '🔄 Refresh', callback_data: 'adm:overview' },
                { text: '🏠 Menu', callback_data: 'adm:menu' }
            ]
        ]
    });
}

async function renderOrdersList(token, chatId, messageId, filter = 'all', page = 0, searchQuery = '') {
    const pageSize = 6;
    const query = {};
    if (filter === 'pending') {
        query.status = { $in: ['Pending', 'Processing'] };
    } else if (filter === 'paid') {
        query.paymentStatus = 'Paid';
    }

    let orders = [];
    let total = 0;

    if (searchQuery) {
        const regex = new RegExp(searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        const matchedUsers = await User.find({ $or: [{ email: regex }, { name: regex }] }).select('_id').lean();
        const userIds = matchedUsers.map(u => u._id);

        const orClauses = [
            { trackingNumber: regex },
            { method: regex },
            { txHash: regex },
            { note: regex },
            { status: regex }
        ];
        if (userIds.length > 0) orClauses.push({ userId: { $in: userIds } });
        if (mongoose.isValidObjectId(searchQuery)) orClauses.push({ _id: searchQuery });

        const searchFilter = { $or: orClauses };
        total = await Order.countDocuments(searchFilter);
        orders = await Order.find(searchFilter, { 'fileData.data': 0 })
            .populate('userId', 'name email')
            .sort({ createdAt: -1 })
            .skip(page * pageSize)
            .limit(pageSize)
            .lean();
    } else {
        total = await Order.countDocuments(query);
        orders = await Order.find(query, { 'fileData.data': 0 })
            .populate('userId', 'name email')
            .sort({ createdAt: -1 })
            .skip(page * pageSize)
            .limit(pageSize)
            .lean();
    }

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const title = searchQuery
        ? `🔍 <b>Order Search:</b> <code>${escHtml(searchQuery)}</code> (${total})`
        : `📦 <b>Orders (${filter.toUpperCase()})</b> — ${total} total`;

    const lines = orders.map((o, idx) => {
        const shortId = String(o._id).slice(-6);
        const email = o.userId?.email || 'Guest';
        const payIcon = o.paymentStatus === 'Paid' ? '🟢' : '🟡';
        const fileCount = Array.isArray(o.fileData) ? o.fileData.length : (o.fileData ? 1 : 0);
        const fileTag = fileCount > 0 ? ` 📎${fileCount}` : '';
        return `${page * pageSize + idx + 1}. <b>#${shortId}</b> | ${escHtml(o.type)} (${escHtml(o.method || o.country || '-')})\n` +
               `   ${payIcon} <b>${fmtMoney(o.price)}</b> • ${escHtml(o.status)} • ${escHtml(email)}${fileTag}`;
    });

    const text = `${title}\nPage ${page + 1}/${totalPages}\n\n` + (lines.length ? lines.join('\n\n') : 'No matching orders found.');

    const orderButtons = [];
    for (let i = 0; i < orders.length; i += 2) {
        const row = [];
        for (const o of orders.slice(i, i + 2)) {
            row.push({
                text: `#${String(o._id).slice(-6)} (${fmtMoney(o.price)})`,
                callback_data: `adm:ord:${o._id}:${filter}:${page}`
            });
        }
        orderButtons.push(row);
    }

    const navRow = [];
    if (!searchQuery) {
        if (page > 0) navRow.push({ text: '⬅️ Prev', callback_data: `adm:orders:${filter}:${page - 1}` });
        if ((page + 1) < totalPages) navRow.push({ text: 'Next ➡️', callback_data: `adm:orders:${filter}:${page + 1}` });
    }

    const filterRow = !searchQuery ? [[
        { text: filter === 'all' ? '• All •' : 'All', callback_data: 'adm:orders:all:0' },
        { text: filter === 'pending' ? '• Pending •' : 'Pending', callback_data: 'adm:orders:pending:0' },
        { text: filter === 'paid' ? '• Paid •' : 'Paid', callback_data: 'adm:orders:paid:0' }
    ]] : [];

    const keyboard = [
        ...orderButtons,
        ...(navRow.length ? [navRow] : []),
        ...filterRow,
        [
            ...(!searchQuery ? [{ text: '🔄 Refresh', callback_data: `adm:orders:${filter}:${page}` }] : []),
            { text: '🏠 Menu', callback_data: 'adm:menu' }
        ]
    ];

    await sendOrEdit(token, chatId, messageId, text, { inline_keyboard: keyboard });
}

async function renderOrderDetail(token, chatId, messageId, orderId, backFilter = 'all', backPage = 0, confirmDelete = false) {
    const o = await Order.findById(orderId, { 'fileData.data': 0 }).populate('userId', 'name email credits').lean();
    if (!o) {
        await sendOrEdit(token, chatId, messageId, '❌ Order not found.', {
            inline_keyboard: [[{ text: '⬅️ Back to Orders', callback_data: `adm:orders:${backFilter}:${backPage}` }]]
        });
        return;
    }

    const fileList = Array.isArray(o.fileData)
        ? o.fileData.map(f => f?.filename || 'attachment')
        : (o.fileData && typeof o.fileData === 'object' ? [o.fileData.filename || 'attachment'] : []);

    const text =
        `📦 <b>Order #${String(o._id).slice(-8)}</b>\n` +
        `🆔 <b>Full ID:</b> <code>${o._id}</code>\n` +
        `📂 <b>Type:</b> ${escHtml(o.type)}${o.country ? ` (${escHtml(o.country)})` : ''}\n` +
        (o.courier ? `🚚 <b>Courier:</b> ${escHtml(o.courier)}\n` : '') +
        (o.method ? `⚙️ <b>Method:</b> ${escHtml(o.method)}\n` : '') +
        `💵 <b>Price:</b> ${fmtMoney(o.price)}\n` +
        `👤 <b>User:</b> ${escHtml(o.userId?.name || 'Guest')} (<code>${escHtml(o.userId?.email || 'N/A')}</code>)\n` +
        `📌 <b>Order Status:</b> <b>${escHtml(o.status)}</b>\n` +
        `💳 <b>Payment:</b> <b>${escHtml(o.paymentStatus)}</b>${o.paymentCurrency ? ` (${escHtml(o.paymentCurrency)})` : ''}\n` +
        (o.trackingNumber ? `🔎 <b>Tracking:</b> <code>${escHtml(o.trackingNumber)}</code>\n` : '') +
        (o.note ? `📝 <b>Note:</b> ${escHtml(o.note)}\n` : '') +
        (o.txHash ? `🔗 <b>TX Hash:</b> <code>${escHtml(o.txHash)}</code>\n` : '') +
        (fileList.length ? `📎 <b>Files (${fileList.length}):</b> ${fileList.map(escHtml).join(', ')}\n` : '') +
        `🕒 <b>Created:</b> ${fmtDate(o.createdAt)}`;

    const keyboard = [
        [
            { text: '✅ Approve (Paid+Done)', callback_data: `adm:ost:${o._id}:approve:${backFilter}:${backPage}` }
        ],
        [
            { text: '🔄 Processing', callback_data: `adm:ost:${o._id}:Processing:${backFilter}:${backPage}` },
            { text: '⏳ Pending', callback_data: `adm:ost:${o._id}:Pending:${backFilter}:${backPage}` },
            { text: '❌ Cancel', callback_data: `adm:ost:${o._id}:Cancelled:${backFilter}:${backPage}` }
        ],
        [
            { text: '💵 Mark Paid', callback_data: `adm:ost:${o._id}:markpaid:${backFilter}:${backPage}` },
            ...(fileList.length ? [{ text: `📎 Download (${fileList.length})`, callback_data: `adm:ofile:${o._id}` }] : [])
        ],
        [
            confirmDelete
                ? { text: '⚠️ CONFIRM DELETE', callback_data: `adm:odel2:${o._id}:${backFilter}:${backPage}` }
                : { text: '🗑️ Delete Order', callback_data: `adm:odel1:${o._id}:${backFilter}:${backPage}` }
        ],
        [
            { text: '⬅️ Back', callback_data: `adm:orders:${backFilter}:${backPage}` },
            { text: '🏠 Menu', callback_data: 'adm:menu' }
        ]
    ];

    await sendOrEdit(token, chatId, messageId, text, { inline_keyboard: keyboard });
}

async function sendOrderFilesToChat(token, chatId, orderId) {
    const order = await Order.findById(orderId).select('fileData').lean();
    if (!order || !order.fileData) {
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ No files attached to this order.' });
        return;
    }

    const files = Array.isArray(order.fileData) ? order.fileData : [order.fileData];
    let sent = 0;
    for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (!f || !f.data) continue;
        const parsed = parseDataUrl(f.data, f.mimeType || 'application/octet-stream');
        if (!parsed || !parsed.buffer.length) continue;
        const fname = f.filename || `order_${String(orderId).slice(-6)}_${i + 1}`;
        await telegramSendDocument(token, chatId, fname, parsed.mimeType, parsed.buffer, `📎 Order #${String(orderId).slice(-6)} — ${fname}`);
        sent++;
    }

    if (sent === 0) {
        await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ File data was empty or unreadable.' });
    }
}

async function renderTransactions(token, chatId, messageId, page = 0) {
    const pageSize = 8;
    const filter = { $or: [{ paymentStatus: 'Paid' }, { txHash: { $ne: null } }] };
    const [total, txs] = await Promise.all([
        Order.countDocuments(filter),
        Order.find(filter, { 'fileData.data': 0 })
            .populate('userId', 'email')
            .sort({ createdAt: -1 })
            .skip(page * pageSize)
            .limit(pageSize)
            .lean()
    ]);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const lines = txs.map((t, idx) => {
        const hash = t.txHash ? `<code>${escHtml(String(t.txHash).slice(0, 22))}...</code>` : 'Manual/Wallet';
        return `${page * pageSize + idx + 1}. <b>${fmtMoney(t.price)}</b> (${escHtml(t.paymentCurrency || 'Crypto')}) — ${escHtml(t.userId?.email || 'Guest')}\n` +
               `   #${String(t._id).slice(-6)} • ${hash} • ${fmtDate(t.createdAt).slice(0, 10)}`;
    });

    const text = `💰 <b>Verified Paid Transactions</b> (${total} total)\nPage ${page + 1}/${totalPages}\n\n` + (lines.length ? lines.join('\n\n') : 'No transactions found.');

    const navRow = [];
    if (page > 0) navRow.push({ text: '⬅️ Prev', callback_data: `adm:tx:${page - 1}` });
    if ((page + 1) < totalPages) navRow.push({ text: 'Next ➡️', callback_data: `adm:tx:${page + 1}` });

    await sendOrEdit(token, chatId, messageId, text, {
        inline_keyboard: [
            ...(navRow.length ? [navRow] : []),
            [
                { text: '🔄 Refresh', callback_data: `adm:tx:${page}` },
                { text: '🏠 Menu', callback_data: 'adm:menu' }
            ]
        ]
    });
}

async function renderUsersList(token, chatId, messageId, page = 0, searchQuery = '') {
    const pageSize = 8;
    let filter = {};
    if (searchQuery) {
        const regex = new RegExp(searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        filter = { $or: [{ email: regex }, { name: regex }] };
    }

    const [total, users] = await Promise.all([
        User.countDocuments(filter),
        User.find(filter)
            .select('name email credits createdAt')
            .sort({ createdAt: -1 })
            .skip(page * pageSize)
            .limit(pageSize)
            .lean()
    ]);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const header = searchQuery
        ? `🔍 <b>User Search:</b> <code>${escHtml(searchQuery)}</code> (${total})`
        : `👥 <b>Registered Users</b> (${total} total)`;

    const lines = users.map((u, idx) =>
        `${page * pageSize + idx + 1}. <b>${escHtml(u.name)}</b> — <b>${fmtMoney(u.credits)}</b>\n` +
        `   <code>${escHtml(u.email)}</code>`
    );

    const text = `${header}\nPage ${page + 1}/${totalPages}\n\n` + (lines.length ? lines.join('\n\n') : 'No users found.');

    const userButtons = [];
    for (let i = 0; i < users.length; i += 2) {
        const row = [];
        for (const u of users.slice(i, i + 2)) {
            row.push({
                text: `${String(u.name || 'User').slice(0, 14)} (${fmtMoney(u.credits)})`,
                callback_data: `adm:usr:${u._id}:${page}`
            });
        }
        userButtons.push(row);
    }

    const navRow = [];
    if (!searchQuery) {
        if (page > 0) navRow.push({ text: '⬅️ Prev', callback_data: `adm:users:${page - 1}` });
        if ((page + 1) < totalPages) navRow.push({ text: 'Next ➡️', callback_data: `adm:users:${page + 1}` });
    }

    await sendOrEdit(token, chatId, messageId, text, {
        inline_keyboard: [
            ...userButtons,
            ...(navRow.length ? [navRow] : []),
            [
                { text: '🔍 Search Users', callback_data: 'adm:search_users' },
                { text: '🏠 Menu', callback_data: 'adm:menu' }
            ]
        ]
    });
}

async function renderUserDetail(token, chatId, messageId, userId, backPage = 0) {
    const u = await User.findById(userId).select('name email credits twoFactorEnabled createdAt').lean();
    if (!u) {
        await sendOrEdit(token, chatId, messageId, '❌ User not found.', {
            inline_keyboard: [[{ text: '⬅️ Back to Users', callback_data: `adm:users:${backPage}` }]]
        });
        return;
    }

    const [orderCount, recentOrders] = await Promise.all([
        Order.countDocuments({ userId: u._id }),
        Order.find({ userId: u._id }, { 'fileData.data': 0 }).sort({ createdAt: -1 }).limit(3).lean()
    ]);

    const recentLines = recentOrders.map(o =>
        `• #${String(o._id).slice(-6)} ${escHtml(o.type)} ${fmtMoney(o.price)} (${escHtml(o.status)})`
    );

    const text =
        `👤 <b>${escHtml(u.name)}</b>\n` +
        `📧 <b>Email:</b> <code>${escHtml(u.email)}</code>\n` +
        `💵 <b>Balance:</b> <b>${fmtMoney(u.credits)}</b>\n` +
        `🔐 <b>2FA:</b> ${u.twoFactorEnabled ? 'Enabled' : 'Disabled'}\n` +
        `📦 <b>Orders:</b> ${orderCount}\n` +
        `🕒 <b>Joined:</b> ${fmtDate(u.createdAt)}\n` +
        (recentLines.length ? `\n<b>Recent Orders:</b>\n${recentLines.join('\n')}` : '');

    await sendOrEdit(token, chatId, messageId, text, {
        inline_keyboard: [
            [
                { text: '+$10', callback_data: `adm:ubal:${u._id}:10:${backPage}` },
                { text: '+$25', callback_data: `adm:ubal:${u._id}:25:${backPage}` },
                { text: '+$50', callback_data: `adm:ubal:${u._id}:50:${backPage}` },
                { text: '-$10', callback_data: `adm:ubal:${u._id}:-10:${backPage}` }
            ],
            [{ text: '✏️ Custom Balance (+/-)', callback_data: `adm:ubal_ask:${u._id}` }],
            [
                { text: '⬅️ Back', callback_data: `adm:users:${backPage}` },
                { text: '🏠 Menu', callback_data: 'adm:menu' }
            ]
        ]
    });
}

async function renderProductsList(token, chatId, messageId, page = 0) {
    const pageSize = 8;
    const [total, prods] = await Promise.all([
        Product.countDocuments(),
        Product.find().sort({ category: 1, courier: 1, name: 1 }).skip(page * pageSize).limit(pageSize).lean()
    ]);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const lines = prods.map((p, idx) =>
        `${page * pageSize + idx + 1}. ${p.active ? '🟢' : '🔴'} <b>${escHtml(p.name)}</b> — <b>${fmtMoney(p.price)}</b>\n` +
        `   ${escHtml(p.courier)} • ${escHtml(p.category)}`
    );

    const text = `🏷️ <b>Products & Pricing</b> (${total} total)\nPage ${page + 1}/${totalPages}\n\n` + (lines.length ? lines.join('\n\n') : 'No products found.');

    const prodButtons = [];
    for (let i = 0; i < prods.length; i += 2) {
        const row = [];
        for (const p of prods.slice(i, i + 2)) {
            row.push({
                text: `${p.active ? '🟢' : '🔴'} ${String(p.name).slice(0, 14)} ($${p.price})`,
                callback_data: `adm:prod:${p._id}:${page}`
            });
        }
        prodButtons.push(row);
    }

    const navRow = [];
    if (page > 0) navRow.push({ text: '⬅️ Prev', callback_data: `adm:prods:${page - 1}` });
    if ((page + 1) < totalPages) navRow.push({ text: 'Next ➡️', callback_data: `adm:prods:${page + 1}` });

    await sendOrEdit(token, chatId, messageId, text, {
        inline_keyboard: [
            ...prodButtons,
            ...(navRow.length ? [navRow] : []),
            [{ text: '🏠 Menu', callback_data: 'adm:menu' }]
        ]
    });
}

async function renderProductDetail(token, chatId, messageId, productId, backPage = 0) {
    const p = await Product.findById(productId).lean();
    if (!p) {
        await sendOrEdit(token, chatId, messageId, '❌ Product not found.', {
            inline_keyboard: [[{ text: '⬅️ Back', callback_data: `adm:prods:${backPage}` }]]
        });
        return;
    }

    const text =
        `🏷️ <b>${escHtml(p.name)}</b>\n` +
        `📂 <b>Category:</b> ${escHtml(p.category)}\n` +
        `🚚 <b>Courier:</b> ${escHtml(p.courier)}\n` +
        `💵 <b>Price:</b> <b>${fmtMoney(p.price)}</b>\n` +
        `📌 <b>Status:</b> ${p.active ? '🟢 Active' : '🔴 Disabled'}\n` +
        (p.badge ? `🔖 <b>Badge:</b> ${escHtml(p.badge)}\n` : '') +
        (p.desc ? `📝 <b>Description:</b> ${escHtml(p.desc)}` : '');

    await sendOrEdit(token, chatId, messageId, text, {
        inline_keyboard: [
            [
                { text: p.active ? '🔴 Disable' : '🟢 Enable', callback_data: `adm:ptog:${p._id}:${backPage}` },
                { text: '💲 Edit Price', callback_data: `adm:pprice_ask:${p._id}` }
            ],
            [
                { text: '⬅️ Back', callback_data: `adm:prods:${backPage}` },
                { text: '🏠 Menu', callback_data: 'adm:menu' }
            ]
        ]
    });
}

async function renderSettings(token, chatId, messageId) {
    const s = (await Settings.findOne().lean()) || {};
    const coins = [
        ['BTC', s.enableBTC !== false, s.walletBTC],
        ['LTC', s.enableLTC !== false, s.walletLTC],
        ['USDT_TRC20', !!s.enableUSDT_TRC20, s.walletUSDT_TRC20],
        ['SOL', !!s.enableSOL, s.walletSOL],
        ['ETH', !!s.enableETH, s.walletETH],
        ['TON', !!s.enableTON, s.walletTON]
    ];

    const coinLines = coins.map(([name, on, addr]) =>
        `${on ? '🟢' : '⚫'} <b>${name}:</b> ${addr ? `<code>${escHtml(addr)}</code>` : '<i>Not set</i>'}`
    );

    const text =
        `⚙️ <b>System Settings</b>\n\n` +
        `💵 <b>Min Deposit:</b> $${s.minDeposit ?? 20}\n` +
        `🎁 <b>Bonus:</b> ${s.depositBonusPercentage ?? 20}% on $${s.depositBonusThreshold ?? 100}+\n` +
        `📧 <b>Admin OTP Email:</b> <code>${escHtml(s.adminEmail || 'N/A')}</code>\n` +
        `⭐ <b>Telegram Stars:</b> ${s.enableTelegramStars !== false ? 'Enabled' : 'Disabled'} (${s.telegramStarsRate ?? 90} Stars/$1)\n\n` +
        `<b>Payment Wallets:</b>\n${coinLines.join('\n')}`;

    await sendOrEdit(token, chatId, messageId, text, {
        inline_keyboard: [[
            { text: '🔄 Refresh', callback_data: 'adm:settings' },
            { text: '🏠 Menu', callback_data: 'adm:menu' }
        ]]
    });
}

// ─── Update Processor (Webhook + Local Polling) ───────────────────────────────
async function processUpdate(update, hooks = {}) {
    if (!update) return;
    const { token, adminIds } = await getAdminBotConfig();
    if (!token) return;

    const invalidate = typeof hooks.invalidateCache === 'function' ? hooks.invalidateCache : () => {};

    try {
        // 1. Handle Inline Button Callbacks
        if (update.callback_query) {
            const cq = update.callback_query;
            const fromId = cq.from?.id;
            const chatId = cq.message?.chat?.id;
            const msgId = cq.message?.message_id;

            if (!isAuthorizedAdmin(fromId, adminIds)) {
                await telegramApi(token, 'answerCallbackQuery', {
                    callback_query_id: cq.id,
                    text: '⛔ Unauthorized access.',
                    show_alert: true
                });
                return;
            }

            await telegramApi(token, 'answerCallbackQuery', { callback_query_id: cq.id }).catch(() => {});
            const parts = String(cq.data || '').split(':');
            const action = parts[1];

            if (action === 'menu') return renderMainMenu(token, chatId, msgId);
            if (action === 'overview') return renderOverview(token, chatId, msgId);
            if (action === 'orders') return renderOrdersList(token, chatId, msgId, parts[2] || 'all', Number(parts[3]) || 0);
            if (action === 'ord') return renderOrderDetail(token, chatId, msgId, parts[2], parts[3] || 'all', Number(parts[4]) || 0);
            if (action === 'ofile') return sendOrderFilesToChat(token, chatId, parts[2]);
            if (action === 'tx') return renderTransactions(token, chatId, msgId, Number(parts[2]) || 0);
            if (action === 'users') return renderUsersList(token, chatId, msgId, Number(parts[2]) || 0);
            if (action === 'usr') return renderUserDetail(token, chatId, msgId, parts[2], Number(parts[3]) || 0);
            if (action === 'prods') return renderProductsList(token, chatId, msgId, Number(parts[2]) || 0);
            if (action === 'prod') return renderProductDetail(token, chatId, msgId, parts[2], Number(parts[3]) || 0);
            if (action === 'settings') return renderSettings(token, chatId, msgId);

            if (action === 'ost') {
                const [, , orderId, target, backFilter = 'all', backPage = '0'] = parts;
                const updateFields = target === 'approve'
                    ? { status: 'Completed', paymentStatus: 'Paid' }
                    : target === 'markpaid'
                        ? { paymentStatus: 'Paid' }
                        : { status: target };
                const updated = await Order.findByIdAndUpdate(orderId, updateFields, { new: true }).lean();
                if (updated) invalidate('admin_orders', `user_orders_${updated.userId}`);
                return renderOrderDetail(token, chatId, msgId, orderId, backFilter, Number(backPage) || 0);
            }

            if (action === 'odel1') {
                return renderOrderDetail(token, chatId, msgId, parts[2], parts[3] || 'all', Number(parts[4]) || 0, true);
            }

            if (action === 'odel2') {
                const [, , orderId, backFilter = 'all', backPage = '0'] = parts;
                const deleted = await Order.findByIdAndDelete(orderId);
                if (deleted) invalidate('admin_orders', `user_orders_${deleted.userId}`);
                return renderOrdersList(token, chatId, msgId, backFilter, Number(backPage) || 0);
            }

            if (action === 'ubal') {
                const [, , userId, deltaStr, backPage = '0'] = parts;
                const delta = Number(deltaStr);
                if (!isNaN(delta) && delta !== 0) {
                    const user = await User.findById(userId);
                    if (user) {
                        user.credits = Math.max(0, (Number(user.credits) || 0) + delta);
                        await user.save();
                        invalidate('admin_users');
                    }
                }
                return renderUserDetail(token, chatId, msgId, userId, Number(backPage) || 0);
            }

            if (action === 'ubal_ask') {
                await telegramApi(token, 'sendMessage', {
                    chat_id: chatId,
                    text: `[USER_BAL:${parts[2]}]\nReply to this message with the amount to add or cut (e.g. <code>25</code> or <code>-10</code>):`,
                    parse_mode: 'HTML',
                    reply_markup: { force_reply: true, selective: true }
                });
                return;
            }

            if (action === 'ptog') {
                const [, , productId, backPage = '0'] = parts;
                const prod = await Product.findById(productId);
                if (prod) {
                    prod.active = !prod.active;
                    await prod.save();
                    invalidate('admin_products', 'public_products');
                }
                return renderProductDetail(token, chatId, msgId, productId, Number(backPage) || 0);
            }

            if (action === 'pprice_ask') {
                await telegramApi(token, 'sendMessage', {
                    chat_id: chatId,
                    text: `[PROD_PRICE:${parts[2]}]\nReply to this message with the new USD price (e.g. <code>35</code>):`,
                    parse_mode: 'HTML',
                    reply_markup: { force_reply: true, selective: true }
                });
                return;
            }

            if (action === 'search_orders') {
                await telegramApi(token, 'sendMessage', {
                    chat_id: chatId,
                    text: `[SEARCH_ORDERS]\nReply with an email, tracking number, TX hash, or order ID:`,
                    reply_markup: { force_reply: true, selective: true }
                });
                return;
            }

            if (action === 'search_users') {
                await telegramApi(token, 'sendMessage', {
                    chat_id: chatId,
                    text: `[SEARCH_USERS]\nReply with a user name or email to search:`,
                    reply_markup: { force_reply: true, selective: true }
                });
                return;
            }
            return;
        }

        // 2. Handle Text Messages & ForceReply Prompts
        if (update.message && update.message.text) {
            const msg = update.message;
            const fromId = msg.from?.id;
            const chatId = msg.chat.id;
            const text = msg.text.trim();

            if (!isAuthorizedAdmin(fromId, adminIds)) {
                await telegramApi(token, 'sendMessage', {
                    chat_id: chatId,
                    text: `⛔ Unauthorized access. Your Telegram ID: <code>${escHtml(fromId)}</code>`,
                    parse_mode: 'HTML'
                }).catch(() => {});
                return;
            }

            // Stateless ForceReply handlers
            const replyText = msg.reply_to_message?.text || '';
            const userBalMatch = replyText.match(/\[USER_BAL:([a-f0-9]{24})\]/i);
            if (userBalMatch) {
                const userId = userBalMatch[1];
                const delta = Number(text.replace(/[^0-9.-]/g, ''));
                if (isNaN(delta) || delta === 0) {
                    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ Invalid number. Reply with e.g. 25 or -10.' });
                    return;
                }
                const user = await User.findById(userId);
                if (!user) {
                    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ User not found.' });
                    return;
                }
                user.credits = Math.max(0, (Number(user.credits) || 0) + delta);
                await user.save();
                invalidate('admin_users');
                await renderUserDetail(token, chatId, null, userId, 0);
                return;
            }

            const prodPriceMatch = replyText.match(/\[PROD_PRICE:([a-f0-9]{24})\]/i);
            if (prodPriceMatch) {
                const productId = prodPriceMatch[1];
                const newPrice = Number(text.replace(/[^0-9.]/g, ''));
                if (isNaN(newPrice) || newPrice < 0) {
                    await telegramApi(token, 'sendMessage', { chat_id: chatId, text: '❌ Invalid price. Reply with a valid number.' });
                    return;
                }
                await Product.findByIdAndUpdate(productId, { price: newPrice });
                invalidate('admin_products', 'public_products');
                await renderProductDetail(token, chatId, null, productId, 0);
                return;
            }

            if (replyText.includes('[SEARCH_ORDERS]')) {
                return renderOrdersList(token, chatId, null, 'all', 0, text);
            }
            if (replyText.includes('[SEARCH_USERS]')) {
                return renderUsersList(token, chatId, null, 0, text);
            }

            // Slash commands
            if (text === '/start' || text === '/menu' || text === '/help') {
                return renderMainMenu(token, chatId, null);
            }
            if (text === '/stats') {
                return renderOverview(token, chatId, null);
            }
            if (text === '/orders') {
                return renderOrdersList(token, chatId, null, 'all', 0);
            }
            if (text === '/users') {
                return renderUsersList(token, chatId, null, 0);
            }
            if (text.startsWith('/search ')) {
                return renderOrdersList(token, chatId, null, 'all', 0, text.slice(8).trim());
            }
            if (text.startsWith('/user ')) {
                return renderUsersList(token, chatId, null, 0, text.slice(6).trim());
            }

            return renderMainMenu(token, chatId, null);
        }
    } catch (err) {
        console.error('[AdminTelegramBot] Update processing error:', err);
    }
}

// ─── Live Admin Notifications ─────────────────────────────────────────────────
async function notifyAdminsOrderEvent(order, title = '📦 New Order Received') {
    try {
        const { token, adminIds } = await getAdminBotConfig();
        if (!token || adminIds.length === 0 || !order) return;

        let userEmail = 'Guest';
        if (order.userId) {
            if (typeof order.userId === 'object' && order.userId.email) {
                userEmail = order.userId.email;
            } else {
                const u = await User.findById(order.userId).select('email').lean();
                if (u?.email) userEmail = u.email;
            }
        }

        const text =
            `${title}\n\n` +
            `🆔 <b>Order:</b> #${String(order._id).slice(-6)}\n` +
            `📂 <b>Type:</b> ${escHtml(order.type)}${order.method ? ` — ${escHtml(order.method)}` : ''}\n` +
            `💵 <b>Amount:</b> ${fmtMoney(order.price)}\n` +
            `👤 <b>User:</b> <code>${escHtml(userEmail)}</code>\n` +
            `💳 <b>Payment:</b> ${escHtml(order.paymentStatus)}${order.paymentCurrency ? ` (${escHtml(order.paymentCurrency)})` : ''}\n` +
            `📌 <b>Status:</b> ${escHtml(order.status)}`;

        const keyboard = {
            inline_keyboard: [[
                { text: '🔎 View & Manage Order', callback_data: `adm:ord:${order._id}:all:0` }
            ]]
        };

        await Promise.all(
            adminIds.map(chatId =>
                telegramApi(token, 'sendMessage', {
                    chat_id: chatId,
                    text,
                    parse_mode: 'HTML',
                    reply_markup: keyboard
                }, 4000).catch(() => {})
            )
        );
    } catch (err) {
        console.warn('[AdminTelegramBot] notifyAdminsOrderEvent error:', err.message);
    }
}

// ─── Local Long-Polling (Non-Serverless Dev Only) ─────────────────────────────
let isPolling = false;
let pollingOffset = 0;
let pollingTimer = null;

async function pollLoop(hooks) {
    if (!isPolling) return;
    try {
        const { token } = await getAdminBotConfig();
        if (!token) {
            pollingTimer = setTimeout(() => pollLoop(hooks), 10000);
            return;
        }
        const res = await telegramApi(token, 'getUpdates', {
            offset: pollingOffset,
            timeout: 20,
            allowed_updates: ['message', 'callback_query']
        }, 25000);

        if (res && res.ok && Array.isArray(res.result)) {
            for (const upd of res.result) {
                pollingOffset = upd.update_id + 1;
                await processUpdate(upd, hooks);
            }
        }
    } catch (err) {
        if (!err.message?.includes('timeout')) {
            console.warn('[AdminTelegramBot] Polling notice:', err.message);
        }
    }
    if (isPolling) {
        pollingTimer = setTimeout(() => pollLoop(hooks), 1000);
    }
}

function start(hooks = {}) {
    if (isPolling) return;
    isPolling = true;
    getAdminBotConfig().then(async ({ token }) => {
        if (!token) return;
        const me = await telegramApi(token, 'getMe').catch(() => null);
        if (me && me.ok) {
            console.log(`[AdminTelegramBot] Connected as @${me.result.username}`);
        }
    });
    pollLoop(hooks);
}

function stop() {
    isPolling = false;
    if (pollingTimer) clearTimeout(pollingTimer);
}

module.exports = {
    getAdminBotConfig,
    telegramApi,
    processUpdate,
    notifyAdminsOrderEvent,
    start,
    stop
};
