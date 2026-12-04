import React, { useEffect, useState, useCallback } from 'react';
import PaymentModal from '../components/PaymentModal';
import API_BASE_URL from '../config';
import { getStoredUser } from '../utils/userSync';

function readCachedOrders(userId) {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(`user_cache_ftid_orders_${userId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function FtidMyOrders() {
  const initialUser = getStoredUser();
  const initialUid = initialUser ? (initialUser.id || initialUser._id) : null;
  const [orders, setOrders] = useState(() => readCachedOrders(initialUid));
  const [loading, setLoading] = useState(() => readCachedOrders(initialUid).length === 0);
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedPaymentOrder, setSelectedPaymentOrder] = useState(null);
  const [downloadingKey, setDownloadingKey] = useState(null);

  const loadOrders = useCallback(async (forceRefresh = false) => {
    const user = getStoredUser();
    const userId = user ? (user.id || user._id) : null;
    if (!userId) {
      setLoading(false);
      return;
    }

    setSyncing(true);
    setErrorMsg('');
    try {
      const qs = forceRefresh ? '?refresh=1' : '';
      const res = await fetch(`${API_BASE_URL}/api/orders/${userId}${qs}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data)) {
        setErrorMsg((data && data.error) || 'Failed to load shipment orders.');
      } else {
        const ftidOrders = data.filter(o => o.type === 'FTID');
        setOrders(ftidOrders);
        try {
          localStorage.setItem(`user_cache_ftid_orders_${userId}`, JSON.stringify(ftidOrders));
        } catch {}
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Network error loading orders. Please try again.');
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    loadOrders(false);
  }, [loadOrders]);

  const handleDownloadFile = async (orderId, fileIdx, fallbackName, inlineData) => {
    const key = `${orderId}_${fileIdx ?? 'single'}`;
    try {
      let dataUrl = inlineData;
      let filename = fallbackName || 'attachment';

      if (!dataUrl) {
        setDownloadingKey(key);
        const token = localStorage.getItem('token');
        const res = await fetch(`${API_BASE_URL}/api/orders/${orderId}/file`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          alert(json.error || 'Failed to download file');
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
        alert('File data not available');
        return;
      }

      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error(err);
      alert('Error downloading file');
    } finally {
      setDownloadingKey(null);
    }
  };

  const getStatusBadge = (status, paymentStatus) => {
    const currentStatus = status || paymentStatus || 'Pending Payment';
    let bgColor = '#f39c12';
    if (currentStatus === 'Pending Payment') bgColor = '#ff9800';
    else if (currentStatus === 'Processing') bgColor = '#17a2b8';
    else if (currentStatus === 'Completed' || currentStatus === 'Paid') bgColor = '#28a745';
    else if (currentStatus === 'Cancelled' || currentStatus === 'Failed') bgColor = '#dc3545';

    return (
      <span style={{ backgroundColor: bgColor, color: '#fff', padding: '4px 10px', borderRadius: '4px', fontSize: '12px', fontWeight: '500' }}>
        {currentStatus}
      </span>
    );
  };

  return (
    <div style={{ padding: '20px 0', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', gap: '12px', flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: '20px', margin: 0, color: '#fff', fontWeight: '500' }}>My Shipment Orders</h2>
        <button
          onClick={() => loadOrders(true)}
          disabled={syncing}
          style={{ backgroundColor: '#25282c', color: '#00f2fe', border: '1px solid #333', padding: '6px 14px', borderRadius: '6px', cursor: syncing ? 'wait' : 'pointer', fontSize: '12px', fontWeight: '600', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <i className={`bx bx-refresh ${syncing ? 'bx-spin' : ''}`}></i>
          {syncing ? 'Syncing...' : 'Refresh'}
        </button>
      </div>

      {errorMsg && (
        <div style={{ backgroundColor: 'rgba(220, 53, 69, 0.15)', border: '1px solid #dc3545', color: '#ff8a80', padding: '12px 16px', borderRadius: '8px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: '13px' }}>{errorMsg}</span>
          <button onClick={() => loadOrders(true)} style={{ backgroundColor: '#dc3545', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}>
            Retry
          </button>
        </div>
      )}

      <div style={{ overflowX: 'auto', backgroundColor: '#1a1a1a', borderRadius: '8px', border: '1px solid #2a2a2a' }}>
        {loading ? (
          <div style={{ padding: '20px', color: '#ccc', textAlign: 'center' }}>Loading orders...</div>
        ) : orders.length === 0 ? (
          <div style={{ padding: '30px', color: '#888', textAlign: 'center' }}>No shipment orders found. Submit your first request above!</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '800px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #333', color: '#fff', fontSize: '14px' }}>
                <th style={{ padding: '15px' }}>ID</th>
                <th style={{ padding: '15px' }}>Country</th>
                <th style={{ padding: '15px' }}>Courier</th>
                <th style={{ padding: '15px' }}>Method</th>
                <th style={{ padding: '15px' }}>Cost</th>
                <th style={{ padding: '15px' }}>Tracking</th>
                <th style={{ padding: '15px' }}>Status</th>
                <th style={{ padding: '15px' }}>Created at</th>
                <th style={{ padding: '15px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order, idx) => (
                <tr key={order._id || idx} style={{ borderBottom: '1px solid #2a2a2a', color: '#ccc', fontSize: '14px', backgroundColor: idx % 2 === 0 ? '#222' : 'transparent' }}>
                  <td style={{ padding: '15px', fontFamily: 'monospace' }}>#{order._id ? order._id.slice(-6) : idx + 100}</td>
                  <td style={{ padding: '15px' }}>{order.country || 'US'}</td>
                  <td style={{ padding: '15px' }}>{order.courier || 'UPS'}</td>
                  <td style={{ padding: '15px' }}>{order.method || 'FTID'}</td>
                  <td style={{ padding: '15px', color: '#4caf50', fontWeight: 'bold' }}>${order.price || 0}</td>
                  <td style={{ padding: '15px', fontFamily: 'monospace' }}>{order.trackingNumber || '-'}</td>
                  <td style={{ padding: '15px' }}>
                    {getStatusBadge(order.status, order.paymentStatus)}
                  </td>
                  <td style={{ padding: '15px', fontSize: '12px' }}>{new Date(order.createdAt).toLocaleDateString()}</td>
                  <td style={{ padding: '15px', display: 'flex', gap: '8px' }}>
                    {order.status === 'Pending Payment' && (
                      <button 
                        onClick={() => setSelectedPaymentOrder(order)} 
                        style={{ background: 'linear-gradient(135deg, #00f2fe, #7f00ff)', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                      >
                        Pay Now
                      </button>
                    )}
                    {Array.isArray(order.fileData) && order.fileData.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {order.fileData.map((file, fidx) => {
                          const key = `${order._id}_${fidx}`;
                          return (
                            <button
                              key={fidx}
                              type="button"
                              disabled={downloadingKey === key}
                              onClick={() => handleDownloadFile(order._id, fidx, file.filename || `file_${fidx}`, file.data)}
                              style={{ backgroundColor: '#007bff', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '4px', opacity: downloadingKey === key ? 0.6 : 1 }}
                            >
                              {downloadingKey === key ? 'Loading...' : 'File 📎'}
                            </button>
                          );
                        })}
                      </div>
                    ) : (order.fileData && (order.fileData.data || order.fileData.hasFile || order.fileData.filename)) && (
                      <button
                        type="button"
                        disabled={downloadingKey === `${order._id}_single`}
                        onClick={() => handleDownloadFile(order._id, null, order.fileData.filename || 'file', order.fileData.data)}
                        style={{ backgroundColor: '#007bff', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '4px', opacity: downloadingKey === `${order._id}_single` ? 0.6 : 1 }}
                      >
                        {downloadingKey === `${order._id}_single` ? 'Loading...' : 'File 📎'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selectedPaymentOrder && (
        <PaymentModal
          order={selectedPaymentOrder}
          onClose={() => setSelectedPaymentOrder(null)}
          onPaymentConfirmed={() => loadOrders(true)}
        />
      )}
    </div>
  );
}
