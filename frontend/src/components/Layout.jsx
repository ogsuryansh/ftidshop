import React, { useState } from 'react';
import { Link, Outlet } from 'react-router-dom';

export default function Layout() {
  const token = localStorage.getItem('token');
  const userStr = localStorage.getItem('user');
  const isLoggedIn = !!(token || userStr);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSignOut = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/login';
  };

  return (
    <>
      <div className="bg_tertiary">
          <div className="align_center pt_2 pb_2 px_4" style={{ fontSize: '13px', lineHeight: '1.5' }}>
              Our support team is available on Telegram at <a href="https://t.me/rts_www" target="_blank" rel="noopener noreferrer">@rts_www</a> / Join our official updates channel by clicking <a href="https://t.me/+VTbJnrPNe-wzYTNh" target="_blank" rel="noopener noreferrer">here</a>
          </div>
      </div>

      <header className="site_header pt_6 pb_6 pl_4 pr_4">
          <div className="container header_flex_container">
              
              {/* Brand Logo */}
              <Link to="/" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
                  <img 
                    src="/assets/images/brand_logo.png" 
                    alt="ParcelHub - FAST. RELIABLE. WORLDWIDE." 
                    className="brand_logo_img"
                    style={{ height: '46px', width: 'auto', display: 'block', objectFit: 'contain' }} 
                  />
              </Link>

              {/* Header Actions */}
              <div className="welcomeblock" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                  {isLoggedIn ? (
                    <>
                      <Link to="/dashboard" className="button pl_4 pr_4 pt_2 pb_2 m_1 radius_large button_solid"><span>Dashboard</span></Link>
                      <button onClick={handleSignOut} className="button pl_4 pr_4 pt_2 pb_2 m_1 radius_large button_outlined" style={{ cursor: 'pointer', background: 'transparent' }}><span className="theme_text_gradient">Sign Out</span></button>
                    </>
                  ) : (
                    <>
                      <Link to="/login" className="button pl_4 pr_4 pt_2 pb_2 m_1 radius_large button_solid"><span>Sign In</span></Link>
                      <Link to="/register" className="button pl_4 pr_4 pt_2 pb_2 m_1 radius_large button_outlined"><span className="theme_text_gradient">Sign Up</span></Link>
                    </>
                  )}
              </div>
          </div>
      </header>

      <Outlet />

      <footer className="pt_12" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
          <div className="container pt_6 pb_6">
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '32px', marginBottom: '40px' }}>
                {/* Brand Column */}
                <div style={{ minWidth: '200px', flex: '1' }}>
                  <Link to="/" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
                    <img src="/assets/images/brand_logo.png" alt="ParcelHub" style={{ height: '36px', width: 'auto', display: 'block' }} />
                  </Link>
                  <p style={{ color: '#666', fontSize: '13px', marginTop: '12px', lineHeight: '1.6', maxWidth: '240px' }}>
                    Professional shipment management &amp; logistics services for customers worldwide.
                  </p>
                </div>

                {/* Services Column */}
                <div style={{ minWidth: '160px' }}>
                  <div style={{ color: '#fff', fontWeight: '600', fontSize: '14px', marginBottom: '14px' }}>Services</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <Link to="/dashboard/ftid/submit" style={{ color: '#666', fontSize: '13px', textDecoration: 'none' }}>Shipment Services</Link>
                    <Link to="/dashboard/receipts/submit" style={{ color: '#666', fontSize: '13px', textDecoration: 'none' }}>Document Services</Link>
                    <Link to="/dashboard" style={{ color: '#666', fontSize: '13px', textDecoration: 'none' }}>My Dashboard</Link>
                  </div>
                </div>

                {/* Company Column */}
                <div style={{ minWidth: '160px' }}>
                  <div style={{ color: '#fff', fontWeight: '600', fontSize: '14px', marginBottom: '14px' }}>Company</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <a href="#features" style={{ color: '#666', fontSize: '13px', textDecoration: 'none' }}>About Us</a>
                    <a href="#how-it-works" style={{ color: '#666', fontSize: '13px', textDecoration: 'none' }}>How It Works</a>
                    <a href="https://t.me/rts_www" target="_blank" rel="noopener noreferrer" style={{ color: '#666', fontSize: '13px', textDecoration: 'none' }}>Contact Support</a>
                  </div>
                </div>

                {/* Legal Column */}
                <div style={{ minWidth: '160px' }}>
                  <div style={{ color: '#fff', fontWeight: '600', fontSize: '14px', marginBottom: '14px' }}>Legal</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span style={{ color: '#666', fontSize: '13px', cursor: 'default' }}>Terms of Service</span>
                    <span style={{ color: '#666', fontSize: '13px', cursor: 'default' }}>Privacy Policy</span>
                    <span style={{ color: '#666', fontSize: '13px', cursor: 'default' }}>Refund Policy</span>
                  </div>
                </div>
              </div>

              <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '24px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                <div className="text_small" style={{ color: '#555' }}>
                  © {new Date().getFullYear()} ParcelHub. All rights reserved.
                </div>
                <div style={{ display: 'flex', gap: '16px' }}>
                  <a href="https://t.me/+VTbJnrPNe-wzYTNh" target="_blank" rel="noopener noreferrer" style={{ color: '#555', fontSize: '13px', textDecoration: 'none' }}>Telegram</a>
                  <a href="https://t.me/rts_www" target="_blank" rel="noopener noreferrer" style={{ color: '#555', fontSize: '13px', textDecoration: 'none' }}>Support</a>
                </div>
              </div>
          </div>
      </footer>
      <div className="sticky_buttons">
          <a href="https://t.me/+VTbJnrPNe-wzYTNh" target="_blank" rel="noopener noreferrer" title="Join Telegram Channel">
            <img src="/assets/images/telegram_icon.jpg" alt="Telegram" />
          </a>
          <a href="https://signal.group/#CjQKIJA5mtLKFm1j9utMG3mKT9CKFykstLW4IxbG76jBKuH_EhCNjf3qLEbisZ8Fr71s8uVd" target="_blank" rel="noopener noreferrer" title="Signal Group">
            <img src="/assets/images/signal_icon.svg" alt="Signal" />
          </a>
      </div>
    </>
  );
}



