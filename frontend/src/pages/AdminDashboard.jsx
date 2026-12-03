import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import API_BASE_URL from '../config';

// Safe JSON parser — prevents SyntaxError crash when localStorage has "undefined" or corrupted data
function safeParseAdmin(raw) {
  if (!raw || raw === 'undefined' || raw === 'null') return null;
  try { return JSON.parse(raw); } catch { return null; }
}

const ADMIN_CACHE_KEYS = {
  users: 'admin_cache_users',
  orders: 'admin_cache_orders',
  products: 'admin_cache_products',
  settings: 'admin_cache_settings'
};

function readAdminCache(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw === 'undefined' || raw === 'null') return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeAdminCache(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [admin, setAdmin] = useState(null);
  const [users, setUsers] = useState(() => readAdminCache(ADMIN_CACHE_KEYS.users, []));
  const [orders, setOrders] = useState(() => readAdminCache(ADMIN_CACHE_KEYS.orders, []));
  const [currentView, setCurrentView] = useState('dashboard'); // dashboard, orders, users, transactions, settings, security
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [downloadingFileKey, setDownloadingFileKey] = useState(null);
  const [orderSearch, setOrderSearch] = useState('');
  const [visibleOrderLimit, setVisibleOrderLimit] = useState(50);

  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordMsg, setPasswordMsg] = useState({ type: '', text: '' });
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  const [settings, setSettings] = useState(() => ({
    minDeposit: 20, 
    depositBonusThreshold: 100, 
    depositBonusPercentage: 20, 
    adminEmail: 'vishalgiri0044@gmail.com',
    enableBTC: true,
    enableLTC: true,
    enableUSDT_TRC20: false,
    enableSOL: false,
    enableETH: false,
    enableTON: false,
    enableTelegramStars: true,
    telegramStarsRate: 90,
    telegramBotToken: '',
    telegramBotUsername: 'Shopstarsh1_bot',
    ...readAdminCache(ADMIN_CACHE_KEYS.settings, {})
  }));
  const [balanceModalUser, setBalanceModalUser] = useState(null);
  const [balanceAmount, setBalanceAmount] = useState('');
  const [balanceAction, setBalanceAction] = useState('add');

  const [products, setProducts] = useState(() => readAdminCache(ADMIN_CACHE_KEYS.products, []));
  const [productCategoryFilter, setProductCategoryFilter] = useState('All');
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [productForm, setProductForm] = useState({
    category: 'United States US',
    courier: 'UPS',
    name: '',
    price: '',
    desc: '',
    badge: '',
    badgeColor: '#d9534f',
    active: true
  });

  const standardCategories = [
    'United States US',
    'Canada CA',
    'Germany DE',
    'United Kingdom UK',
    'France FR',
    'Insider Scans "Only tracking needed"'
  ];

  const categoryOptions = Array.from(new Set([
    ...standardCategories,
    ...products.map(p => p.category).filter(Boolean)
  ]));

  const standardCouriers = [
    'UPS',
    'FedEx',
    'USPS',
    'DHL',
    'Canada Post',
    'Purolator',
    'DPD',
    'GLS',
    'Hermes',
    'DHL Express'
  ];

  const courierOptions = Array.from(new Set([
    ...standardCouriers,
    ...products.map(p => p.courier).filter(Boolean)
  ]));

  const standardMethodNames = [
    'FTID',
    'FTIDV3',
    'FTIDNA',
    'LIT',
    'UPS RTS Manual',
    'Rts insider city/any state'
  ];

  const methodOptions = Array.from(new Set([
    ...standardMethodNames,
    ...products.map(p => p.name).filter(Boolean)
  ]));

  const handleLogout = useCallback(() => {
    localStorage.removeItem('admin_token');
    localStorage.removeItem('admin');
    Object.values(ADMIN_CACHE_KEYS).forEach((k) => localStorage.removeItem(k));
    navigate('/admin/login');
  }, [navigate]);

  const getAuthHeaders = useCallback(() => {
    const token = localStorage.getItem('admin_token');
    return {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    };
  }, []);

  const fetchData = useCallback(async (forceRefresh = false) => {
    const token = localStorage.getItem('admin_token');
    if (!token) {
      handleLogout();
      return;
    }

    const qs = forceRefresh ? '?refresh=1' : '';
    setIsLoadingData(true);
    setLoadError('');
    try {
      const [uRes, oRes, pRes, sRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/admin/users${qs}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/api/admin/orders${qs}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/api/admin/products${qs}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/api/settings${qs}`, { headers: getAuthHeaders() })
      ]);

      if (uRes.status === 401 || uRes.status === 403 || oRes.status === 401 || oRes.status === 403) {
        handleLogout();
        return;
      }

      const [uData, oData, pData, sData] = await Promise.all([
        uRes.json().catch(() => null),
        oRes.json().catch(() => null),
        pRes.json().catch(() => null),
        sRes.json().catch(() => null)
      ]);

      const errors = [];
      if (!uRes.ok) errors.push(`Users: ${uData?.error || uRes.status}`);
      if (!oRes.ok) errors.push(`Orders: ${oData?.error || oRes.status}`);
      if (!pRes.ok) errors.push(`Products: ${pData?.error || pRes.status}`);
      if (!sRes.ok) errors.push(`Settings: ${sData?.error || sRes.status}`);
      if (errors.length > 0) setLoadError(errors.join(' | '));

      if (Array.isArray(uData)) {
        setUsers(uData);
        writeAdminCache(ADMIN_CACHE_KEYS.users, uData);
      }
      if (Array.isArray(oData)) {
        setOrders(oData);
        writeAdminCache(ADMIN_CACHE_KEYS.orders, oData);
      }
      if (Array.isArray(pData)) {
        setProducts(pData);
        writeAdminCache(ADMIN_CACHE_KEYS.products, pData);
      }
      if (sData && !sData.error) {
        setSettings(prev => {
          const merged = { ...prev, ...sData };
          writeAdminCache(ADMIN_CACHE_KEYS.settings, merged);
          return merged;
        });
      }
    } catch (err) {
      console.error('Fetch admin data error:', err);
      setLoadError('Failed to connect to backend server: ' + err.message);
    } finally {
      setIsLoadingData(false);
    }
  }, [getAuthHeaders, handleLogout]);

  const handleDownloadOrderFile = async (orderId, fileIdx, fallbackName, inlineData) => {
    const key = `${orderId}_${fileIdx ?? 'single'}`;
    try {
      let dataUrl = inlineData;
      let filename = fallbackName || 'user_attachment';

      if (!dataUrl) {
        setDownloadingFileKey(key);
        const res = await fetch(`${API_BASE_URL}/api/admin/order/${orderId}/file`, {
          headers: getAuthHeaders()
        });
        if (res.status === 401 || res.status === 403) {
          handleLogout();
          return;
        }
        const json = await res.json();
        if (!res.ok) {
          alert(json.error || 'Failed to download attachment');
          return;
        }
        const fd = json.fileData;
        if (Array.isArray(fd)) {
          const item = fd[fileIdx] || fd[0];
          dataUrl = item?.data;
          filename = item?.filename || filename;
        } else if (fd && fd.data) {
          dataUrl = fd.data;
          filename = fd.filename || filename;
        }
      }

      if (!dataUrl) {
        alert('Attachment data not found');
        return;
      }

      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Download file error:', err);
      alert('Error downloading attachment');
    } finally {
      setDownloadingFileKey(null);
    }
  };

  useEffect(() => {
    const adminData = localStorage.getItem('admin');
    const token = localStorage.getItem('admin_token');
    if (!adminData || adminData === "undefined" || !token) {
      navigate('/admin/login');
      return;
    }
    const parsed = safeParseAdmin(adminData);
    if (!parsed) {
      // Corrupted data — clear it and redirect to login
      localStorage.removeItem('admin');
      localStorage.removeItem('admin_token');
      navigate('/admin/login');
      return;
    }
    setAdmin(parsed);
    fetchData();
  }, [navigate, fetchData]);

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    try {
      const url = editingProduct 
        ? `${API_BASE_URL}/api/admin/products/${editingProduct._id}`
        : `${API_BASE_URL}/api/admin/products`;
      const method = editingProduct ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: getAuthHeaders(),
        body: JSON.stringify({
          ...productForm,
          price: Number(productForm.price)
        })
      });

      if (res.status === 401 || res.status === 403) {
        handleLogout();
        return;
      }

      if (res.ok) {
        setIsProductModalOpen(false);
        setEditingProduct(null);
        setProductForm({
          category: productCategoryFilter !== 'All' ? productCategoryFilter : 'United States US',
          courier: 'UPS',
          name: '',
          price: '',
          desc: '',
          badge: '',
          badgeColor: '#d9534f',
          active: true
        });
        fetchData();
      } else {
        const data = await res.json();
        alert(data.error || 'Failed to save product');
      }
    } catch (err) {
      console.error(err);
      alert('Error saving product');
    }
  };

  const handleDeleteProduct = async (productId) => {
    if (!window.confirm("⚠️ Are you sure you want to delete this product?")) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/products/${productId}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      if (res.status === 401 || res.status === 403) {
        handleLogout();
        return;
      }
      if (res.ok) {
        setProducts(prev => prev.filter(p => p._id !== productId));
      } else {
        alert('Failed to delete product');
      }
    } catch (err) {
      console.error(err);
      alert('Error deleting product');
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/settings`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(settings)
      });
      if (res.ok) alert('Settings saved successfully!');
      else alert('Failed to save settings');
    } catch (err) {
      alert('Error saving settings');
    }
  };

  const handleBalanceUpdate = async (e) => {
    e.preventDefault();
    if (!balanceAmount || isNaN(Number(balanceAmount))) return alert('Invalid amount');
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/users/${balanceModalUser._id}/balance`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: balanceAction, amount: Number(balanceAmount) })
      });
      if (res.ok) {
        setBalanceModalUser(null);
        setBalanceAmount('');
        fetchData();
        alert('Balance updated successfully!');
      } else {
        alert('Failed to update balance');
      }
    } catch (err) {
      alert('Error updating balance');
    }
  };

  const handleToggleProductActive = async (product) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/products/${product._id}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ active: !product.active })
      });
      if (res.ok) {
        fetchData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleStatusChange = async (orderId, updateObj) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/order/${orderId}/status`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(updateObj)
      });
      if (res.status === 401 || res.status === 403) {
        handleLogout();
        return;
      }
      fetchData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteOrder = async (orderId) => {
    if (!window.confirm("⚠️ Are you sure you want to delete this order? This action cannot be undone.")) {
      return;
    }
    setDeletingId(orderId);
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/order/${orderId}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      if (res.status === 401 || res.status === 403) {
        handleLogout();
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setOrders(prev => prev.filter(o => o._id !== orderId));
      } else {
        alert(data.error || 'Failed to delete order');
      }
    } catch (err) {
      console.error('Delete order error:', err);
      alert('Error deleting order');
    } finally {
      setDeletingId(null);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordMsg({ type: '', text: '' });
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordMsg({ type: 'error', text: 'New passwords do not match!' });
      return;
    }
    if (passwordForm.newPassword.length < 6) {
      setPasswordMsg({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    setIsUpdatingPassword(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/change-password`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword
        })
      });
      const data = await res.json();
      if (res.ok) {
        setPasswordMsg({ type: 'success', text: data.message || 'Password updated successfully!' });
        setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      } else {
        setPasswordMsg({ type: 'error', text: data.error || 'Failed to update password.' });
      }
    } catch (err) {
      setPasswordMsg({ type: 'error', text: 'Server connection error.' });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  // Derived real transactions from paid/confirmed orders (NO dummy data)
  const paidOrders = orders.filter(o => o.paymentStatus === 'Paid' || o.txHash);

  if (!admin) return <div style={{ color: '#fff', padding: '20px' }}>Loading Admin Panel...</div>;

  return (
    <div style={{ display: 'flex', height: '100vh', backgroundColor: '#141617', position: 'relative', overflow: 'hidden' }}>
      
      {/* Mobile Sidebar Overlay */}
      {isSidebarOpen && (
        <div 
          onClick={() => setIsSidebarOpen(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 40 }}
        />
      )}

      {/* Responsive Sidebar */}
      <div style={{ 
        width: '250px', backgroundColor: '#1c1e1f', padding: '30px 20px', borderRight: '1px solid #2a2a2a', 
        display: 'flex', flexDirection: 'column', gap: '30px', boxSizing: 'border-box',
        position: 'fixed', top: 0, bottom: 0, left: isSidebarOpen ? 0 : '-250px',
        transition: 'left 0.3s ease', zIndex: 50
      }} className="admin-sidebar">
        
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="logo text_large weight_bold transform_uppercase" style={{ color: '#fff' }}>
             FTID<span className="color_secondary">.Admin</span>
          </div>
          <button onClick={() => setIsSidebarOpen(false)} className="hide-desktop" style={{ background: 'transparent', border: 'none', color: '#fff', fontSize: '24px', cursor: 'pointer' }}>
             <i className='bx bx-x'></i>
          </button>
        </div>

        <div>
          <div style={{ fontWeight: 'bold', marginBottom: '15px', fontSize: '15px', color: '#fff' }}>Menu</div>
          <button onClick={() => { setCurrentView('dashboard'); setIsSidebarOpen(false); }} style={{ display: 'flex', alignItems: 'center', gap: '10px', color: currentView === 'dashboard' ? '#00f2fe' : '#999', fontSize: '14px', padding: '10px 0', background: 'transparent', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left' }}>
            <i className='bx bxs-dashboard'></i> Dashboard Overview
          </button>
          <button onClick={() => { setCurrentView('orders'); setIsSidebarOpen(false); }} style={{ display: 'flex', alignItems: 'center', gap: '10px', color: currentView === 'orders' ? '#00f2fe' : '#999', fontSize: '14px', padding: '10px 0', background: 'transparent', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left' }}>
            <i className='bx bx-cart'></i> Manage Orders ({orders.length})
          </button>
          <button onClick={() => { setCurrentView('transactions'); setIsSidebarOpen(false); }} style={{ display: 'flex', alignItems: 'center', gap: '10px', color: currentView === 'transactions' ? '#00f2fe' : '#999', fontSize: '14px', padding: '10px 0', background: 'transparent', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left' }}>
            <i className='bx bx-money'></i> Deposit Transactions ({paidOrders.length})
          </button>
          <button onClick={() => { setCurrentView('products'); setIsSidebarOpen(false); }} style={{ display: 'flex', alignItems: 'center', gap: '10px', color: currentView === 'products' ? '#00f2fe' : '#999', fontSize: '14px', padding: '10px 0', background: 'transparent', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left' }}>
            <i className='bx bx-purchase-tag-alt'></i> Products & Pricing ({products.length})
          </button>
          <button onClick={() => { setCurrentView('users'); setIsSidebarOpen(false); }} style={{ display: 'flex', alignItems: 'center', gap: '10px', color: currentView === 'users' ? '#00f2fe' : '#999', fontSize: '14px', padding: '10px 0', background: 'transparent', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left' }}>
            <i className='bx bx-user'></i> Manage Users ({users.length})
          </button>
          <button onClick={() => { setCurrentView('settings'); setIsSidebarOpen(false); }} style={{ display: 'flex', alignItems: 'center', gap: '10px', color: currentView === 'settings' ? '#00f2fe' : '#999', fontSize: '14px', padding: '10px 0', background: 'transparent', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left' }}>
            <i className='bx bx-cog'></i> System Settings
          </button>
          <button onClick={() => { setCurrentView('security'); setIsSidebarOpen(false); }} style={{ display: 'flex', alignItems: 'center', gap: '10px', color: currentView === 'security' ? '#00f2fe' : '#999', fontSize: '14px', padding: '10px 0', background: 'transparent', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left' }}>
            <i className='bx bx-lock-alt'></i> Admin Security
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', width: '100%', marginLeft: 0, height: '100vh', overflowY: 'auto' }} className="admin-main-content">
        
        {/* Topbar */}
        <div style={{ padding: '15px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#1c1e1f', borderBottom: '1px solid #2a2a2a' }}>
          <button onClick={() => setIsSidebarOpen(true)} style={{ background: 'transparent', border: 'none', color: '#fff', fontSize: '28px', cursor: 'pointer' }} className="admin-menu-btn">
             <i className='bx bx-menu'></i>
          </button>
          
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginLeft: 'auto' }}>
            <button
              onClick={() => fetchData(true)}
              disabled={isLoadingData}
              style={{ backgroundColor: '#25282c', color: '#00f2fe', border: '1px solid #333', padding: '6px 12px', borderRadius: '6px', cursor: isLoadingData ? 'wait' : 'pointer', fontSize: '12px', fontWeight: 'bold', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              title="Fetch latest data from database"
            >
              <i className={`bx bx-refresh ${isLoadingData ? 'bx-spin' : ''}`}></i>
              {isLoadingData ? 'Syncing...' : 'Refresh'}
            </button>
            <div style={{ color: '#fff', fontSize: '14px' }}>🔒 <strong>{admin.username}</strong></div>
            <button onClick={handleLogout} className="button_solid p_2 radius_medium weight_bold" style={{ border: 'none', cursor: 'pointer', backgroundColor: '#e74c3c', fontSize: '12px' }}>
              Logout
            </button>
          </div>
        </div>

        {/* Dashboard Content */}
        <div style={{ padding: '20px', flex: 1, boxSizing: 'border-box' }}>
          {loadError && (
            <div style={{ backgroundColor: 'rgba(231, 76, 60, 0.15)', border: '1px solid #e74c3c', color: '#ff8a80', padding: '12px 16px', borderRadius: '8px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '13px' }}>⚠️ <strong>Database / API Error:</strong> {loadError}</span>
              <button onClick={() => fetchData(true)} style={{ backgroundColor: '#e74c3c', color: '#fff', border: 'none', padding: '6px 14px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}>
                Retry
              </button>
            </div>
          )}
          
          {currentView === 'dashboard' && (
            <div>
              <h2 className="text_xlarge mb_4">Dashboard Overview</h2>
              <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                <div className="bg_secondary radius_medium p_6" style={{ flex: '1 1 300px', borderLeft: '4px solid #4caf50' }}>
                  <div className="text_small color_neutral mb_2">Total Revenue (Paid)</div>
                  <div className="text_xxlarge weight_bold" style={{ color: '#4caf50' }}>
                    ${orders.filter(o => o.paymentStatus === 'Paid').reduce((sum, o) => sum + (o.price || 0), 0).toFixed(2)}
                  </div>
                </div>
                <div className="bg_secondary radius_medium p_6" style={{ flex: '1 1 300px', borderLeft: '4px solid #ff9800' }}>
                  <div className="text_small color_neutral mb_2">Total Orders</div>
                  <div className="text_xxlarge weight_bold">{orders.length}</div>
                </div>
                <div className="bg_secondary radius_medium p_6" style={{ flex: '1 1 300px', borderLeft: '4px solid #03a9f4' }}>
                  <div className="text_small color_neutral mb_2">Registered Users</div>
                  <div className="text_xxlarge weight_bold">{users.length}</div>
                </div>
              </div>
            </div>
          )}

          {currentView === 'transactions' && (
            <div className="bg_secondary radius_medium p_6" style={{ overflowX: 'auto' }}>
              <h3 className="text_large mb_4">Verified Deposit Transactions</h3>
              <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse', minWidth: '600px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #333' }}>
                    <th className="p_2">Hash ID</th>
                    <th className="p_2">Order ID</th>
                    <th className="p_2">User</th>
                    <th className="p_2">Currency</th>
                    <th className="p_2">Amount</th>
                    <th className="p_2">Date</th>
                    <th className="p_2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {paidOrders.map(t => (
                    <tr key={t._id} style={{ borderBottom: '1px solid #333' }}>
                      <td className="p_2" style={{ fontSize: '11px', fontFamily: 'monospace', color: '#00f2fe', maxWidth: '280px', wordBreak: 'break-all' }}>
                        {t.txHash ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span>{t.txHash}</span>
                            <i className="bx bx-copy" style={{ cursor: 'pointer', color: '#00f2fe', flexShrink: 0 }} title="Copy Hash ID" onClick={() => navigator.clipboard.writeText(t.txHash)}></i>
                          </div>
                        ) : (
                          <span style={{ color: '#777' }}>Manual Approval</span>
                        )}
                      </td>
                      <td className="p_2 color_neutral" style={{ fontSize: '11px', fontFamily: 'monospace' }}>{t._id.slice(-8)}</td>
                      <td className="p_2">{t.userId?.email || 'Guest'}</td>
                      <td className="p_2" style={{ fontWeight: 'bold' }}>{t.paymentCurrency || 'Crypto'}</td>
                      <td className="p_2" style={{ color: '#4caf50', fontWeight: 'bold' }}>${t.price || 0}</td>
                      <td className="p_2" style={{ fontSize: '12px' }}>{new Date(t.createdAt).toLocaleDateString()}</td>
                      <td className="p_2">
                        <span style={{ 
                            color: '#4caf50',
                            fontWeight: 'bold',
                            backgroundColor: 'rgba(76, 175, 80, 0.1)',
                            padding: '4px 8px', borderRadius: '4px', fontSize: '12px'
                        }}>Paid</span>
                      </td>
                    </tr>
                  ))}
                  {paidOrders.length === 0 && <tr><td colSpan="7" className="p_4 align_center color_neutral">No confirmed payment transactions found yet.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {currentView === 'orders' && (() => {
            const q = orderSearch.trim().toLowerCase();
            const filteredOrders = q
              ? orders.filter(o =>
                  (o.userId?.email || '').toLowerCase().includes(q) ||
                  (o.trackingNumber || '').toLowerCase().includes(q) ||
                  (o.method || '').toLowerCase().includes(q) ||
                  (o.type || '').toLowerCase().includes(q) ||
                  (o.status || '').toLowerCase().includes(q) ||
                  (o.txHash || '').toLowerCase().includes(q)
                )
              : orders;
            const displayedOrders = filteredOrders.slice(0, visibleOrderLimit);

            return (
            <div className="bg_secondary radius_medium p_6" style={{ overflowX: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
                <h3 className="text_large" style={{ margin: 0 }}>Manage Orders ({filteredOrders.length})</h3>
                <input
                  type="text"
                  value={orderSearch}
                  onChange={e => { setOrderSearch(e.target.value); setVisibleOrderLimit(50); }}
                  placeholder="Search email, tracking, method, status..."
                  style={{ padding: '8px 12px', backgroundColor: '#1a1a1a', color: '#fff', border: '1px solid #333', borderRadius: '6px', fontSize: '13px', minWidth: '240px', outline: 'none' }}
                />
              </div>
              <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse', minWidth: '950px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #333' }}>
                    <th className="p_2">Type</th>
                    <th className="p_2">User</th>
                    <th className="p_2">Details</th>
                    <th className="p_2">File</th>
                    <th className="p_2">Price</th>
                    <th className="p_2">Status</th>
                    <th className="p_2">Payment</th>
                    <th className="p_2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedOrders.map(o => (
                    <tr key={o._id} style={{ borderBottom: '1px solid #333' }}>
                      <td className="p_2">
                        <span style={{ fontWeight: 'bold', color: '#ff8c00' }}>{o.type}</span>
                        <div style={{ fontSize: '11px', color: '#888' }}>{o.method || o.country}</div>
                      </td>
                      <td className="p_2" style={{ fontSize: '13px' }}>{o.userId?.email || 'Guest'}</td>
                      <td className="p_2" style={{ fontSize: '12px', maxWidth: '250px', wordBreak: 'break-word' }}>
                        {o.trackingNumber && <div><strong>Track:</strong> {o.trackingNumber}</div>}
                        {o.note && <div style={{ color: '#aaa', fontStyle: 'italic' }}>"{o.note}"</div>}
                      </td>
                      <td className="p_2">
                        {Array.isArray(o.fileData) && o.fileData.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            {o.fileData.map((file, idx) => {
                              const dlKey = `${o._id}_${idx}`;
                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  disabled={downloadingFileKey === dlKey}
                                  onClick={() => handleDownloadOrderFile(o._id, idx, file.filename || `user_attachment_${idx}`, file.data)}
                                  style={{ backgroundColor: '#007bff', color: '#fff', border: 'none', padding: '4px 8px', borderRadius: '4px', fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px', opacity: downloadingFileKey === dlKey ? 0.6 : 1 }}
                                >
                                  📎 {downloadingFileKey === dlKey ? 'Loading...' : (file.filename ? (file.filename.length > 15 ? file.filename.slice(0, 12) + '...' : file.filename) : 'File')}
                                </button>
                              );
                            })}
                          </div>
                        ) : (o.fileData && (o.fileData.data || o.fileData.hasFile || o.fileData.filename)) ? (
                          <button
                            type="button"
                            disabled={downloadingFileKey === `${o._id}_single`}
                            onClick={() => handleDownloadOrderFile(o._id, null, o.fileData.filename || 'user_attachment', o.fileData.data)}
                            style={{ backgroundColor: '#007bff', color: '#fff', border: 'none', padding: '4px 8px', borderRadius: '4px', fontSize: '12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px', opacity: downloadingFileKey === `${o._id}_single` ? 0.6 : 1 }}
                          >
                            📎 {downloadingFileKey === `${o._id}_single` ? 'Loading...' : (o.fileData.filename ? (o.fileData.filename.length > 15 ? o.fileData.filename.slice(0, 12) + '...' : o.fileData.filename) : 'File')}
                          </button>
                        ) : (
                          <span style={{ color: '#666', fontSize: '12px' }}>No file</span>
                        )}
                      </td>
                      <td className="p_2" style={{ color: '#4caf50', fontWeight: 'bold' }}>${o.price || 0}</td>
                      <td className="p_2">
                        <select 
                          value={o.status || 'Pending Payment'} 
                          onChange={(e) => handleStatusChange(o._id, { status: e.target.value })}
                          style={{ padding: '6px', backgroundColor: '#1a1a1a', color: '#fff', border: '1px solid #333', borderRadius: '4px', fontSize: '12px' }}
                        >
                          <option value="Pending Payment">Pending Payment</option>
                          <option value="Pending">Pending</option>
                          <option value="Processing">Processing</option>
                          <option value="Completed">Completed</option>
                          <option value="Cancelled">Cancelled</option>
                        </select>
                      </td>
                      <td className="p_2">
                        <select 
                          value={o.paymentStatus || 'Pending Payment'} 
                          onChange={(e) => handleStatusChange(o._id, { paymentStatus: e.target.value })}
                          style={{ padding: '6px', backgroundColor: '#1a1a1a', color: '#fff', border: '1px solid #333', borderRadius: '4px', fontSize: '12px' }}
                        >
                          <option value="Pending Payment">Pending Payment</option>
                          <option value="Paid">Paid</option>
                          <option value="Failed">Failed</option>
                        </select>
                        {o.paymentCurrency && (
                          <div style={{ fontSize: '11px', color: '#aaa', marginTop: '4px', fontWeight: 'bold' }}>
                            {o.paymentCurrency}
                          </div>
                        )}
                        {o.txHash ? (
                          <div style={{ marginTop: '5px', fontSize: '10px', fontFamily: 'monospace', color: '#00f2fe', maxWidth: '240px', wordBreak: 'break-all', backgroundColor: '#0d1117', padding: '4px 6px', borderRadius: '4px', border: '1px solid #21262d' }}>
                            <div style={{ color: '#8b949e', fontSize: '9px', fontWeight: 'bold', textTransform: 'uppercase' }}>Hash ID:</div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                              <span>{o.txHash}</span>
                              <i className="bx bx-copy" style={{ cursor: 'pointer', color: '#00f2fe', flexShrink: 0 }} title="Copy Hash ID" onClick={() => navigator.clipboard.writeText(o.txHash)}></i>
                            </div>
                          </div>
                        ) : o.paymentStatus === 'Paid' ? (
                          <div style={{ fontSize: '10px', color: '#888', marginTop: '3px' }}>
                            {o.paymentMethod === 'Wallet Balance' ? 'Wallet Balance' : 'Manual Approval'}
                          </div>
                        ) : null}
                      </td>
                      <td className="p_2">
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                          <button
                            onClick={() => handleStatusChange(o._id, { status: 'Completed', paymentStatus: 'Paid' })}
                            style={{ backgroundColor: '#28a745', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer', fontWeight: 'bold' }}
                            title="Approve order and mark as paid"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleDeleteOrder(o._id)}
                            disabled={deletingId === o._id}
                            style={{ backgroundColor: '#dc3545', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer', fontWeight: 'bold', opacity: deletingId === o._id ? 0.5 : 1 }}
                            title="Delete order permanently"
                          >
                            {deletingId === o._id ? 'Deleting...' : '🗑️ Delete'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {displayedOrders.length === 0 && <tr><td colSpan="8" className="p_4 align_center color_neutral">No orders found.</td></tr>}
                </tbody>
              </table>
              {filteredOrders.length > visibleOrderLimit && (
                <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '16px' }}>
                  <button
                    onClick={() => setVisibleOrderLimit(prev => prev + 50)}
                    style={{ backgroundColor: '#25282c', color: '#00f2fe', border: '1px solid #333', padding: '8px 18px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}
                  >
                    Load 50 More ({filteredOrders.length - visibleOrderLimit} remaining)
                  </button>
                  <button
                    onClick={() => setVisibleOrderLimit(filteredOrders.length)}
                    style={{ backgroundColor: '#1a1a1a', color: '#ccc', border: '1px solid #333', padding: '8px 18px', borderRadius: '6px', cursor: 'pointer', fontSize: '13px' }}
                  >
                    Show All
                  </button>
                </div>
              )}
            </div>
            );
          })()}

          {currentView === 'users' && (
            <div className="bg_secondary radius_medium p_6" style={{ overflowX: 'auto' }}>
              <h3 className="text_large mb_4">Manage Users ({users.length})</h3>
              <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse', minWidth: '600px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #333' }}>
                    <th className="p_2">Name</th>
                    <th className="p_2">Email</th>
                    <th className="p_2">Credits</th>
                    <th className="p_2">Joined</th>
                    <th className="p_2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(u => (
                    <tr key={u._id} style={{ borderBottom: '1px solid #333' }}>
                      <td className="p_2">{u.name}</td>
                      <td className="p_2">{u.email}</td>
                      <td className="p_2" style={{ color: '#4caf50', fontWeight: 'bold' }}>${u.credits}</td>
                      <td className="p_2">{new Date(u.createdAt).toLocaleDateString()}</td>
                      <td className="p_2">
                        <button onClick={() => setBalanceModalUser(u)} style={{ backgroundColor: '#2196f3', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer', fontWeight: 'bold' }}>
                          💰 Edit Balance
                        </button>
                      </td>
                    </tr>
                  ))}
                   {users.length === 0 && <tr><td colSpan="5" className="p_4 align_center color_neutral">No users found.</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {currentView === 'settings' && (
            <div className="bg_secondary radius_medium p_6">
              <h3 className="text_large mb_4">System Settings</h3>
              <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '500px' }}>
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', color: '#ccc', fontSize: '14px' }}>Minimum Deposit ($)</label>
                  <input type="number" step="any" value={settings.minDeposit} onChange={e => setSettings({...settings, minDeposit: e.target.value})} style={{ width: '100%', padding: '12px', borderRadius: '6px', backgroundColor: '#1a1a1a', border: '1px solid #333', color: '#fff', outline: 'none' }} />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', color: '#ccc', fontSize: '14px' }}>Deposit Bonus Threshold ($)</label>
                  <input type="number" step="any" value={settings.depositBonusThreshold} onChange={e => setSettings({...settings, depositBonusThreshold: e.target.value})} style={{ width: '100%', padding: '12px', borderRadius: '6px', backgroundColor: '#1a1a1a', border: '1px solid #333', color: '#fff', outline: 'none' }} />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', color: '#ccc', fontSize: '14px' }}>Deposit Bonus Percentage (%)</label>
                  <input type="number" step="any" value={settings.depositBonusPercentage} onChange={e => setSettings({...settings, depositBonusPercentage: e.target.value})} style={{ width: '100%', padding: '12px', borderRadius: '6px', backgroundColor: '#1a1a1a', border: '1px solid #333', color: '#fff', outline: 'none' }} />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', color: '#ccc', fontSize: '14px' }}>Admin Login OTP Email</label>
                  <input type="email" required value={settings.adminEmail || ''} onChange={e => setSettings({...settings, adminEmail: e.target.value})} style={{ width: '100%', padding: '12px', borderRadius: '6px', backgroundColor: '#1a1a1a', border: '1px solid #333', color: '#fff', outline: 'none' }} />
                  <p style={{ margin: '6px 0 0', fontSize: '12px', color: '#888' }}>The email address that receives the 6-digit 2FA code during Admin Login.</p>
                </div>
                <hr style={{ border: 'none', borderTop: '1px solid #333', margin: '14px 0' }} />

                {/* ─── Telegram Stars Settings Card ─── */}
                <div style={{
                  backgroundColor: '#161920',
                  border: `1px solid ${settings.enableTelegramStars !== false ? 'rgba(255, 215, 0, 0.4)' : 'rgba(255, 255, 255, 0.08)'}`,
                  borderRadius: '12px',
                  padding: '20px',
                  boxShadow: settings.enableTelegramStars !== false ? '0 4px 20px rgba(255, 215, 0, 0.12)' : 'none',
                  transition: 'all 0.2s ease'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        width: '42px', height: '42px', borderRadius: '50%',
                        backgroundColor: 'rgba(255, 215, 0, 0.15)', color: '#ffd700',
                        fontSize: '22px'
                      }}>
                        ⭐
                      </span>
                      <div>
                        <div style={{ color: '#fff', fontWeight: '800', fontSize: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          Telegram Stars (XTR) Payment Bot
                          <span style={{
                            fontSize: '10px', padding: '2px 8px', borderRadius: '12px',
                            background: 'linear-gradient(90deg, #ffd700, #ff8c00)',
                            color: '#000', fontWeight: '800', letterSpacing: '0.5px'
                          }}>
                            OFFICIAL
                          </span>
                        </div>
                        <div style={{ fontSize: '12px', color: settings.enableTelegramStars !== false ? '#4ade80' : '#888', display: 'flex', alignItems: 'center', gap: '5px', marginTop: '3px' }}>
                          <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: settings.enableTelegramStars !== false ? '#4ade80' : '#666', display: 'inline-block' }}></span>
                          {settings.enableTelegramStars !== false ? 'Active (Bot accepts Telegram Stars payments)' : 'Disabled (Hidden from users)'}
                        </div>
                      </div>
                    </div>

                    <label style={{
                      display: 'inline-flex', alignItems: 'center', gap: '8px',
                      cursor: 'pointer', userSelect: 'none',
                      padding: '6px 14px', borderRadius: '20px',
                      backgroundColor: settings.enableTelegramStars !== false ? 'rgba(255, 215, 0, 0.15)' : 'rgba(255, 255, 255, 0.04)',
                      border: `1px solid ${settings.enableTelegramStars !== false ? 'rgba(255, 215, 0, 0.5)' : '#333'}`
                    }}>
                      <input
                        type="checkbox"
                        checked={settings.enableTelegramStars !== false}
                        onChange={e => setSettings({ ...settings, enableTelegramStars: e.target.checked })}
                        style={{ width: '16px', height: '16px', accentColor: '#ffd700', cursor: 'pointer' }}
                      />
                      <span style={{ fontSize: '12px', fontWeight: '800', color: settings.enableTelegramStars !== false ? '#ffd700' : '#888' }}>
                        {settings.enableTelegramStars !== false ? 'ENABLED' : 'DISABLED'}
                      </span>
                    </label>
                  </div>

                  <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#aaa', lineHeight: '1.5' }}>
                    Runs natively inside your Node.js backend on host/VPS. Automatically generates official <code>t.me/$...</code> Telegram Stars invoice links, auto-approves pre-checkout queries, and marks orders as Paid / auto-credits wallet balance instantly upon payment.
                  </p>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '14px' }}>
                    <div>
                      <label style={{ display: 'block', marginBottom: '6px', color: '#ccc', fontSize: '12px', fontWeight: '700' }}>
                        ⭐ Telegram Stars per $1.00 USD (Exchange Rate)
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        required
                        value={settings.telegramStarsRate ?? 90}
                        onChange={e => setSettings({ ...settings, telegramStarsRate: Number(e.target.value) })}
                        style={{
                          width: '100%', padding: '10px 12px', borderRadius: '6px',
                          backgroundColor: '#101217', border: '1px solid rgba(255, 215, 0, 0.3)',
                          color: '#ffd700', outline: 'none', fontSize: '14px', fontWeight: '700'
                        }}
                      />
                      <p style={{ margin: '4px 0 0', fontSize: '11px', color: '#888' }}>
                        Live conversion: $15 = <strong>{Math.round(15 * (Number(settings.telegramStarsRate) || 90)).toLocaleString()} Stars</strong> | $50 = <strong>{Math.round(50 * (Number(settings.telegramStarsRate) || 90)).toLocaleString()} Stars</strong>
                      </p>
                    </div>

                    <div>
                      <label style={{ display: 'block', marginBottom: '6px', color: '#ccc', fontSize: '12px', fontWeight: '700' }}>
                        🤖 Telegram Bot Username
                      </label>
                      <input
                        type="text"
                        placeholder="Shopstarsh1_bot"
                        value={settings.telegramBotUsername || ''}
                        onChange={e => setSettings({ ...settings, telegramBotUsername: e.target.value })}
                        style={{
                          width: '100%', padding: '10px 12px', borderRadius: '6px',
                          backgroundColor: '#101217', border: '1px solid #2a2e39',
                          color: '#00f2fe', outline: 'none', fontSize: '13px'
                        }}
                      />
                      <p style={{ margin: '4px 0 0', fontSize: '11px', color: '#888' }}>
                        Direct Bot Link: <a href={`https://t.me/${settings.telegramBotUsername || 'Shopstarsh1_bot'}`} target="_blank" rel="noreferrer" style={{ color: '#00f2fe' }}>@{settings.telegramBotUsername || 'Shopstarsh1_bot'}</a>
                      </p>
                    </div>
                  </div>

                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <label style={{ color: '#ccc', fontSize: '12px', fontWeight: '700' }}>
                        🔑 Telegram Bot API Token (from @BotFather)
                      </label>
                      {settings.hasTelegramBotToken && (
                        <span style={{ fontSize: '11px', color: '#4ade80', fontWeight: '700' }}>
                          ✔ Token Active & Configured
                        </span>
                      )}
                    </div>
                    <input
                      type="password"
                      placeholder={settings.hasTelegramBotToken ? "•••••••••••••••••••• (Leave blank to keep active token)" : "Enter Bot Token from @BotFather"}
                      value={settings.telegramBotToken || ''}
                      onChange={e => setSettings({ ...settings, telegramBotToken: e.target.value })}
                      style={{
                        width: '100%', padding: '10px 12px', borderRadius: '6px',
                        backgroundColor: '#101217', border: '1px solid #2a2e39',
                        color: '#fff', outline: 'none', fontSize: '13px',
                        fontFamily: 'monospace'
                      }}
                    />
                    <p style={{ margin: '4px 0 0', fontSize: '11px', color: '#888' }}>
                      Stored securely in database. Enter a new token to update, or leave blank to keep current token.
                    </p>
                  </div>
                </div>

                <hr style={{ border: 'none', borderTop: '1px solid #333', margin: '14px 0' }} />
                <div>
                  <h4 style={{ margin: '0 0 6px', color: '#fff', fontSize: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <i className='bx bx-coin-stack' style={{ color: '#00f2fe' }}></i>
                    Payment Coins & Wallet Addresses
                  </h4>
                  <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#888' }}>
                    Turn individual cryptocurrencies ON or OFF to control which coins are available to users during checkout and deposits.
                  </p>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {[
                    { key: 'BTC', label: 'Bitcoin (BTC)', icon: '₿', toggleField: 'enableBTC', walletField: 'walletBTC', color: '#f7931a' },
                    { key: 'LTC', label: 'Litecoin (LTC)', icon: 'Ł', toggleField: 'enableLTC', walletField: 'walletLTC', color: '#345d9d' },
                    { key: 'USDT_TRC20', label: 'USDT (TRC20)', icon: '₮', toggleField: 'enableUSDT_TRC20', walletField: 'walletUSDT_TRC20', color: '#26a17b' },
                    { key: 'SOL', label: 'Solana (SOL)', icon: '◎', toggleField: 'enableSOL', walletField: 'walletSOL', color: '#14f195' },
                    { key: 'ETH', label: 'Ethereum (ETH)', icon: 'Ξ', toggleField: 'enableETH', walletField: 'walletETH', color: '#627eea' },
                    { key: 'TON', label: 'Toncoin (TON)', icon: '💎', toggleField: 'enableTON', walletField: 'walletTON', color: '#0098ea' },
                  ].map(coin => {
                    const isEnabled = settings[coin.toggleField] ?? (coin.key === 'BTC' || coin.key === 'LTC');
                    return (
                      <div
                        key={coin.key}
                        style={{
                          backgroundColor: '#161920',
                          border: `1px solid ${isEnabled ? 'rgba(0, 242, 254, 0.35)' : 'rgba(255, 255, 255, 0.08)'}`,
                          borderRadius: '10px',
                          padding: '16px',
                          transition: 'all 0.2s ease',
                          boxShadow: isEnabled ? '0 2px 10px rgba(0, 242, 254, 0.08)' : 'none'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <span style={{
                              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                              width: '34px', height: '34px', borderRadius: '50%',
                              backgroundColor: `${coin.color}22`, color: coin.color,
                              fontSize: '17px', fontWeight: 'bold'
                            }}>
                              {coin.icon}
                            </span>
                            <div>
                              <div style={{ color: '#fff', fontWeight: '700', fontSize: '14px' }}>{coin.label}</div>
                              <div style={{ fontSize: '12px', color: isEnabled ? '#4ade80' : '#888', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: isEnabled ? '#4ade80' : '#666', display: 'inline-block' }}></span>
                                {isEnabled ? 'Active (Visible to Users)' : 'Disabled (Hidden from Users)'}
                              </div>
                            </div>
                          </div>

                          {/* Toggle Checkbox Switch */}
                          <label style={{
                            display: 'inline-flex', alignItems: 'center', gap: '8px',
                            cursor: 'pointer', userSelect: 'none',
                            padding: '6px 12px', borderRadius: '20px',
                            backgroundColor: isEnabled ? 'rgba(0, 242, 254, 0.12)' : 'rgba(255, 255, 255, 0.04)',
                            border: `1px solid ${isEnabled ? 'rgba(0, 242, 254, 0.4)' : '#333'}`
                          }}>
                            <input
                              type="checkbox"
                              checked={!!isEnabled}
                              onChange={e => setSettings({ ...settings, [coin.toggleField]: e.target.checked })}
                              style={{ width: '16px', height: '16px', accentColor: '#00f2fe', cursor: 'pointer' }}
                            />
                            <span style={{ fontSize: '12px', fontWeight: '700', color: isEnabled ? '#00f2fe' : '#888' }}>
                              {isEnabled ? 'TURNED ON' : 'TURNED OFF'}
                            </span>
                          </label>
                        </div>

                        <div>
                          <label style={{ display: 'block', marginBottom: '6px', color: '#aaa', fontSize: '12px' }}>
                            Deposit Wallet Address
                          </label>
                          <input
                            type="text"
                            placeholder={`Enter ${coin.label} deposit address`}
                            value={settings[coin.walletField] || ''}
                            onChange={e => setSettings({ ...settings, [coin.walletField]: e.target.value })}
                            style={{
                              width: '100%',
                              padding: '10px 12px',
                              borderRadius: '6px',
                              backgroundColor: '#101217',
                              border: '1px solid #2a2e39',
                              color: '#fff',
                              outline: 'none',
                              fontSize: '13px',
                              fontFamily: 'monospace'
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button type="submit" style={{ background: 'linear-gradient(135deg, #00f2fe 0%, #7f00ff 100%)', color: '#fff', border: 'none', padding: '14px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', fontSize: '15px', marginTop: '10px' }}>Save Settings</button>
              </form>
            </div>
          )}

          {currentView === 'security' && (
            <div className="bg_secondary radius_medium p_6">
              <h3 className="text_large mb_2">Admin Security</h3>
              <p style={{ color: '#aaa', fontSize: '13px', marginBottom: '24px' }}>Update your administrative login password.</p>
              
              {passwordMsg.text && (
                <div style={{
                  padding: '12px 16px',
                  borderRadius: '8px',
                  marginBottom: '20px',
                  fontSize: '13px',
                  fontWeight: '600',
                  maxWidth: '500px',
                  backgroundColor: passwordMsg.type === 'success' ? 'rgba(76, 175, 80, 0.15)' : 'rgba(239, 83, 80, 0.15)',
                  border: `1px solid ${passwordMsg.type === 'success' ? '#4caf50' : '#ef5350'}`,
                  color: passwordMsg.type === 'success' ? '#81c784' : '#ef5350'
                }}>
                  {passwordMsg.type === 'success' ? '✅ ' : '⚠️ '} {passwordMsg.text}
                </div>
              )}

              <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '500px' }}>
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', color: '#ccc', fontSize: '13px', fontWeight: '600' }}>Current Password</label>
                  <input
                    type="password"
                    required
                    placeholder="Enter current password"
                    value={passwordForm.currentPassword}
                    onChange={e => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
                    style={{ width: '100%', padding: '12px 14px', borderRadius: '8px', backgroundColor: '#1a1a1a', border: '1px solid #333', color: '#fff', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', marginBottom: '8px', color: '#ccc', fontSize: '13px', fontWeight: '600' }}>New Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Enter new password (min. 6 characters)"
                    value={passwordForm.newPassword}
                    onChange={e => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                    style={{ width: '100%', padding: '12px 14px', borderRadius: '8px', backgroundColor: '#1a1a1a', border: '1px solid #333', color: '#fff', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', marginBottom: '8px', color: '#ccc', fontSize: '13px', fontWeight: '600' }}>Confirm New Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Re-enter new password"
                    value={passwordForm.confirmPassword}
                    onChange={e => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                    style={{ width: '100%', padding: '12px 14px', borderRadius: '8px', backgroundColor: '#1a1a1a', border: '1px solid #333', color: '#fff', outline: 'none', boxSizing: 'border-box' }}
                  />
                </div>

                <button
                  type="submit"
                  disabled={isUpdatingPassword}
                  style={{
                    background: 'linear-gradient(135deg, #00f2fe 0%, #7f00ff 100%)',
                    color: '#fff',
                    border: 'none',
                    padding: '12px',
                    borderRadius: '8px',
                    cursor: isUpdatingPassword ? 'not-allowed' : 'pointer',
                    fontWeight: 'bold',
                    fontSize: '14px',
                    marginTop: '6px'
                  }}
                >
                  {isUpdatingPassword ? 'Updating Password...' : 'Update Password'}
                </button>
              </form>
            </div>
          )}

          {currentView === 'products' && (
            <div className="bg_secondary radius_medium p_6" style={{ overflowX: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '15px' }}>
                <div>
                  <h3 className="text_large" style={{ margin: 0 }}>Products & Pricing ({products.length})</h3>
                  <p style={{ color: '#999', fontSize: '13px', margin: '4px 0 0 0' }}>Manage store categories, couriers, methods, and prices in real-time.</p>
                </div>
                <button
                  onClick={() => {
                    setEditingProduct(null);
                    const initialCategory = productCategoryFilter !== 'All' ? productCategoryFilter : 'United States US';
                    setProductForm({
                      category: initialCategory,
                      courier: 'UPS',
                      name: '',
                      price: '',
                      desc: '',
                      badge: '',
                      badgeColor: '#d9534f',
                      active: true
                    });
                    setIsProductModalOpen(true);
                  }}
                  style={{ background: 'linear-gradient(135deg, #00f2fe 0%, #7f00ff 100%)', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer', fontSize: '13px' }}
                >
                  + Add New Product
                </button>
              </div>

              {/* Category Filters */}
              <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', overflowX: 'auto', paddingBottom: '5px' }}>
                {['All', ...Array.from(new Set(products.map(p => p.category)))].map(cat => (
                  <button
                    key={cat}
                    onClick={() => setProductCategoryFilter(cat)}
                    style={{
                      backgroundColor: productCategoryFilter === cat ? '#00f2fe' : '#2a2a2a',
                      color: productCategoryFilter === cat ? '#000' : '#ccc',
                      border: 'none',
                      padding: '6px 14px',
                      borderRadius: '15px',
                      fontSize: '12px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* Products Table */}
              <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse', minWidth: '750px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #333', color: '#888', fontSize: '12px', textTransform: 'uppercase' }}>
                    <th className="p_2">Category / Country</th>
                    <th className="p_2">Courier</th>
                    <th className="p_2">Method Name</th>
                    <th className="p_2">Price ($)</th>
                    <th className="p_2">Badge</th>
                    <th className="p_2">Status</th>
                    <th className="p_2" style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {products
                    .filter(p => productCategoryFilter === 'All' || p.category === productCategoryFilter)
                    .map(p => (
                    <tr key={p._id} style={{ borderBottom: '1px solid #2a2a2a' }}>
                      <td className="p_2" style={{ fontSize: '13px', color: '#fff' }}>{p.category}</td>
                      <td className="p_2" style={{ fontSize: '13px', color: '#00f2fe' }}>{p.courier}</td>
                      <td className="p_2" style={{ fontSize: '13px', color: '#fff', fontWeight: 'bold' }}>{p.name}</td>
                      <td className="p_2" style={{ fontSize: '14px', color: '#4caf50', fontWeight: 'bold' }}>${p.price}</td>
                      <td className="p_2">
                        {p.badge ? (
                          <span style={{ backgroundColor: p.badgeColor || '#d9534f', color: '#fff', fontSize: '10px', padding: '2px 6px', borderRadius: '10px' }}>
                            {p.badge}
                          </span>
                        ) : (
                          <span style={{ color: '#666', fontSize: '12px' }}>—</span>
                        )}
                      </td>
                      <td className="p_2">
                        <button
                          onClick={() => handleToggleProductActive(p)}
                          style={{
                            backgroundColor: p.active ? '#1b5e20' : '#424242',
                            color: p.active ? '#81c784' : '#aaa',
                            border: 'none',
                            padding: '3px 8px',
                            borderRadius: '10px',
                            fontSize: '11px',
                            cursor: 'pointer'
                          }}
                        >
                          {p.active ? 'Active' : 'Disabled'}
                        </button>
                      </td>
                      <td className="p_2" style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                          <button
                            onClick={() => {
                              setEditingProduct(p);
                              setProductForm({
                                category: p.category,
                                courier: p.courier,
                                name: p.name,
                                price: p.price,
                                desc: p.desc || '',
                                badge: p.badge || '',
                                badgeColor: p.badgeColor || '#d9534f',
                                active: p.active
                              });
                              setIsProductModalOpen(true);
                            }}
                            style={{ backgroundColor: '#2196f3', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer', fontWeight: 'bold' }}
                          >
                            ✏️ Edit
                          </button>
                          <button
                            onClick={() => handleDeleteProduct(p._id)}
                            style={{ backgroundColor: '#dc3545', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer', fontWeight: 'bold' }}
                          >
                            🗑️ Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {products.length === 0 && (
                    <tr><td colSpan="7" className="p_4 align_center color_neutral">No products found.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Product Add/Edit Modal */}
      {isProductModalOpen && (
        <div style={{
          position: 'fixed', inset: 0,
          backgroundColor: 'rgba(5, 7, 10, 0.88)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          display: 'flex', justifyContent: 'center', alignItems: 'center',
          zIndex: 9999, padding: '16px', overflowY: 'auto'
        }}>
          <div style={{
            backgroundColor: '#12151a',
            background: 'linear-gradient(145deg, #161a22 0%, #0e1014 100%)',
            border: '1px solid rgba(0, 242, 254, 0.3)',
            borderRadius: '20px',
            width: '100%', maxWidth: '520px',
            padding: '24px 20px', color: '#fff', boxSizing: 'border-box',
            maxHeight: '90vh', overflowY: 'auto', margin: 'auto',
            position: 'relative', boxShadow: '0 20px 50px rgba(0,0,0,0.8)'
          }}>
            {/* Close button */}
            <button
              type="button"
              onClick={() => setIsProductModalOpen(false)}
              aria-label="Close modal"
              style={{
                position: 'absolute', top: '16px', right: '16px',
                width: '32px', height: '32px', borderRadius: '50%',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                color: '#aaa', fontSize: '18px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', outline: 'none'
              }}
            >
              ✕
            </button>

            <h3 style={{ marginTop: 0, color: '#00f2fe', fontSize: '20px', fontWeight: '700', marginBottom: '20px', paddingRight: '35px' }}>
              {editingProduct ? '✏️ Edit Product / Method' : '➕ Add New Product / Method'}
            </h3>
            <form onSubmit={handleSaveProduct} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#8a94a6', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Category / Country</label>
                <select
                  value={categoryOptions.includes(productForm.category) ? productForm.category : '__custom__'}
                  onChange={e => {
                    if (e.target.value === '__custom__') {
                      setProductForm({ ...productForm, category: '' });
                    } else {
                      setProductForm({ ...productForm, category: e.target.value });
                    }
                  }}
                  style={{ width: '100%', padding: '12px 14px', borderRadius: '10px', backgroundColor: '#161a22', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', outline: 'none', boxSizing: 'border-box', fontSize: '13px', marginBottom: (!categoryOptions.includes(productForm.category) || productForm.category === '') ? '8px' : '0' }}
                >
                  {categoryOptions.map(cat => (
                    <option key={cat} value={cat} style={{ backgroundColor: '#161a22', color: '#fff' }}>{cat}</option>
                  ))}
                  <option value="__custom__" style={{ backgroundColor: '#161a22', color: '#00f2fe' }}>➕ Type Custom Category / Country...</option>
                </select>
                {(!categoryOptions.includes(productForm.category) || productForm.category === '') && (
                  <input
                    type="text"
                    required
                    placeholder='Enter new custom category (e.g. United Kingdom UK)'
                    value={productForm.category}
                    onChange={e => setProductForm({ ...productForm, category: e.target.value })}
                    style={{ width: '100%', padding: '12px 14px', borderRadius: '10px', backgroundColor: '#161a22', border: '1px solid #00f2fe', color: '#fff', outline: 'none', boxSizing: 'border-box', fontSize: '13px', marginTop: '6px' }}
                  />
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#8a94a6', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Courier</label>
                <select
                  value={courierOptions.includes(productForm.courier) ? productForm.courier : '__custom__'}
                  onChange={e => {
                    if (e.target.value === '__custom__') {
                      setProductForm({ ...productForm, courier: '' });
                    } else {
                      setProductForm({ ...productForm, courier: e.target.value });
                    }
                  }}
                  style={{ width: '100%', padding: '12px 14px', borderRadius: '10px', backgroundColor: '#161a22', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', outline: 'none', boxSizing: 'border-box', fontSize: '13px', marginBottom: (!courierOptions.includes(productForm.courier) || productForm.courier === '') ? '8px' : '0' }}
                >
                  {courierOptions.map(cour => (
                    <option key={cour} value={cour} style={{ backgroundColor: '#161a22', color: '#fff' }}>{cour}</option>
                  ))}
                  <option value="__custom__" style={{ backgroundColor: '#161a22', color: '#00f2fe' }}>➕ Type Custom Courier...</option>
                </select>
                {(!courierOptions.includes(productForm.courier) || productForm.courier === '') && (
                  <input
                    type="text"
                    required
                    placeholder='Enter new custom courier (e.g. Royal Mail, DPD)'
                    value={productForm.courier}
                    onChange={e => setProductForm({ ...productForm, courier: e.target.value })}
                    style={{ width: '100%', padding: '12px 14px', borderRadius: '10px', backgroundColor: '#161a22', border: '1px solid #00f2fe', color: '#fff', outline: 'none', boxSizing: 'border-box', fontSize: '13px', marginTop: '6px' }}
                  />
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#8a94a6', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Method Name</label>
                <select
                  value={methodOptions.includes(productForm.name) ? productForm.name : '__custom__'}
                  onChange={e => {
                    if (e.target.value === '__custom__') {
                      setProductForm({ ...productForm, name: '' });
                    } else {
                      setProductForm({ ...productForm, name: e.target.value });
                    }
                  }}
                  style={{ width: '100%', padding: '12px 14px', borderRadius: '10px', backgroundColor: '#161a22', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', outline: 'none', boxSizing: 'border-box', fontSize: '13px', marginBottom: (!methodOptions.includes(productForm.name) || productForm.name === '') ? '8px' : '0' }}
                >
                  {methodOptions.map(mName => (
                    <option key={mName} value={mName} style={{ backgroundColor: '#161a22', color: '#fff' }}>{mName}</option>
                  ))}
                  <option value="__custom__" style={{ backgroundColor: '#161a22', color: '#00f2fe' }}>➕ Type Custom Method Name...</option>
                </select>
                {(!methodOptions.includes(productForm.name) || productForm.name === '') && (
                  <input
                    type="text"
                    required
                    placeholder='Enter new custom method name (e.g. FTID, LIT)'
                    value={productForm.name}
                    onChange={e => setProductForm({ ...productForm, name: e.target.value })}
                    style={{ width: '100%', padding: '12px 14px', borderRadius: '10px', backgroundColor: '#161a22', border: '1px solid #00f2fe', color: '#fff', outline: 'none', boxSizing: 'border-box', fontSize: '13px', marginTop: '6px' }}
                  />
                )}
              </div>

              <div style={{ display: 'flex', gap: '15px' }}>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#8a94a6', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Price ($ USD)</label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="any"
                    placeholder='70'
                    value={productForm.price}
                    onChange={e => setProductForm({ ...productForm, price: e.target.value })}
                    style={{ width: '100%', padding: '12px 14px', borderRadius: '10px', backgroundColor: '#161a22', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', outline: 'none', boxSizing: 'border-box', fontSize: '13px' }}
                  />
                </div>

                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#8a94a6', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Badge Color</label>
                  <input
                    type="color"
                    value={productForm.badgeColor}
                    onChange={e => setProductForm({ ...productForm, badgeColor: e.target.value })}
                    style={{ width: '100%', height: '45px', padding: '2px', borderRadius: '10px', backgroundColor: '#161a22', border: '1px solid rgba(255,255,255,0.1)', cursor: 'pointer', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#8a94a6', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Badge Text (Optional)</label>
                <input
                  type="text"
                  placeholder='e.g. Click to read description or Label is required'
                  value={productForm.badge}
                  onChange={e => setProductForm({ ...productForm, badge: e.target.value })}
                  style={{ width: '100%', padding: '12px 14px', borderRadius: '10px', backgroundColor: '#161a22', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', outline: 'none', boxSizing: 'border-box', fontSize: '13px' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#8a94a6', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Description (Optional)</label>
                <textarea
                  rows="3"
                  placeholder='Detailed description shown to user when clicking description badge'
                  value={productForm.desc}
                  onChange={e => setProductForm({ ...productForm, desc: e.target.value })}
                  style={{ width: '100%', padding: '12px 14px', borderRadius: '10px', backgroundColor: '#161a22', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', outline: 'none', resize: 'vertical', boxSizing: 'border-box', fontSize: '13px' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '5px 0' }}>
                <input
                  type="checkbox"
                  id="activeCheck"
                  checked={productForm.active}
                  onChange={e => setProductForm({ ...productForm, active: e.target.checked })}
                  style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: '#00f2fe' }}
                />
                <label htmlFor="activeCheck" style={{ fontSize: '13px', color: '#ccc', cursor: 'pointer', fontWeight: '600' }}>Active in Store Catalog</label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '15px' }}>
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
                  style={{ backgroundColor: 'rgba(255,255,255,0.08)', color: '#ccc', border: '1px solid rgba(255,255,255,0.15)', padding: '12px 20px', borderRadius: '10px', cursor: 'pointer', fontWeight: '600', fontSize: '13px' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{ background: 'linear-gradient(135deg, #00f2fe 0%, #7f00ff 100%)', color: '#fff', border: 'none', padding: '12px 28px', borderRadius: '10px', fontWeight: '700', cursor: 'pointer', fontSize: '13px', boxShadow: '0 4px 15px rgba(0,242,254,0.3)' }}
                >
                  {editingProduct ? 'Save Changes' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Balance Modal */}
      {balanceModalUser && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)', zIndex: 9999, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
          <div style={{ backgroundColor: '#1c1e1f', padding: '24px', borderRadius: '12px', width: '100%', maxWidth: '400px', border: '1px solid rgba(0, 242, 254, 0.3)' }}>
            <h3 style={{ color: '#fff', marginTop: 0, fontSize: '18px' }}>Update Balance</h3>
            <p style={{ color: '#aaa', fontSize: '14px', marginBottom: '20px' }}>User: <strong style={{color: '#fff'}}>{balanceModalUser.email}</strong></p>
            
            <form onSubmit={handleBalanceUpdate}>
              <div style={{ marginBottom: '15px' }}>
                <label style={{ display: 'block', color: '#ccc', marginBottom: '8px', fontSize: '13px' }}>Action</label>
                <select value={balanceAction} onChange={e => setBalanceAction(e.target.value)} style={{ width: '100%', padding: '10px', backgroundColor: '#12151a', color: '#fff', border: '1px solid #333', borderRadius: '6px', outline: 'none' }}>
                  <option value="add">Add Funds</option>
                  <option value="cut">Cut Funds</option>
                </select>
              </div>
              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', color: '#ccc', marginBottom: '8px', fontSize: '13px' }}>Amount ($)</label>
                <input type="number" step="any" required value={balanceAmount} onChange={e => setBalanceAmount(e.target.value)} style={{ width: '100%', padding: '10px', backgroundColor: '#12151a', color: '#fff', border: '1px solid #333', borderRadius: '6px', boxSizing: 'border-box', outline: 'none' }} />
              </div>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setBalanceModalUser(null)} style={{ padding: '8px 16px', backgroundColor: '#333', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>Cancel</button>
                <button type="submit" style={{ padding: '8px 16px', background: 'linear-gradient(135deg, #00f2fe 0%, #7f00ff 100%)', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' }}>Update Balance</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <style>{`
        @media (min-width: 992px) {
          .admin-sidebar { left: 0 !important; }
          .admin-main-content { margin-left: 250px !important; }
          .hide-desktop { display: none !important; }
          .admin-menu-btn { display: none !important; }
        }
      `}</style>
    </div>
  );
}
