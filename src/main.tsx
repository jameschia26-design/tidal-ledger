import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import Inspector from './Inspector';

type Section = 'Overview' | 'Customers' | 'Vendors' | 'Banking' | 'General ledger' | 'Reports' | 'Settings';
const groups: { label: string; items: { name: Section; icon: string }[] }[] = [
  { label: 'WORKSPACE', items: [{ name: 'Overview', icon: '◫' }, { name: 'Customers', icon: '♧' }, { name: 'Vendors', icon: '◇' }, { name: 'Banking', icon: '▤' }, { name: 'General ledger', icon: '▦' }] },
  { label: 'INSIGHTS', items: [{ name: 'Reports', icon: '▥' }] },
];

function App() {
  const [section, setSection] = useState<Section>('Overview');
  return <div className="app">
    <aside className="sidebar" aria-label="Main navigation">
      <div className="brand"><span className="brand-mark">✳</span><div><strong>tidal</strong><small>LEDGER</small></div></div>
      <div className="workspace"><span className="workspace-icon">T</span><span><strong>Your workspace</strong><small>No company open</small></span><span className="chevron">⌄</span></div>
      <nav>{groups.map(group => <div className="nav-group" key={group.label}><p>{group.label}</p>{group.items.map(item => <button key={item.name} className={section === item.name ? 'nav-item active' : 'nav-item'} onClick={() => setSection(item.name)} aria-current={section === item.name ? 'page' : undefined}><span className="nav-icon" aria-hidden="true">{item.icon}</span>{item.name}</button>)}</div>)}</nav>
      <div className="sidebar-bottom"><button className={section === 'Settings' ? 'nav-item active' : 'nav-item'} onClick={() => setSection('Settings')} aria-current={section === 'Settings' ? 'page' : undefined}><span className="nav-icon" aria-hidden="true">⚙</span>Settings</button><div className="local-note"><span>✦</span><div><strong>Made for a clearer view</strong><p>Your accounting workspace, thoughtfully simple.</p></div></div></div>
    </aside>
    <main className="main"><header className="topbar"><span>WORKSPACE <span className="slash">/</span> <b>{section}</b></span><span className="early"><span className="dot"/> EARLY PREVIEW</span></header>
      {section === 'Overview' ? <div className="content"><div className="heading"><div><div className="eyebrow">YOUR WORKSPACE</div><h1>A little more clarity,<br/><em>every day.</em></h1><p>Welcome to Tidal Ledger. A calmer place to bring your books together.</p></div><div className="heading-art" aria-hidden="true"><span>✳</span></div></div>
        <div className="notice"><span className="notice-icon">i</span><div><strong>You're seeing an early preview</strong><p>No company data is available. Importing, accounting, reports and sign-in are not available in this preview.</p></div></div>
        <div className="section-heading"><div><span className="eyebrow">LET'S GET STARTED</span><h2>Make yourself at home</h2><p>First, you'll need a company to work with.</p></div><span className="step">01 <span>/ 01</span></span></div>
        <div className="setup-card"><div className="setup-icon" aria-hidden="true">▧</div><div className="setup-copy"><div className="badge">COMING LATER</div><h3>Bring your company over</h3><p>Peachtree backup import is not available. Local backup inspection requires the separate inspector server described in the README.</p><button disabled>Import a .ptb file <span>↗</span></button></div><div className="card-decoration" aria-hidden="true">✳</div></div>
        <Inspector /><div className="bottom-grid"><div className="quiet-card"><div className="quiet-icon">◷</div><div><h3>Recent activity</h3><p>Nothing to show yet. Activity will appear here when this feature is available.</p></div></div><div className="quiet-card"><div className="quiet-icon">▥</div><div><h3>At a glance</h3><p>Financial summaries aren't available in this preview.</p></div></div></div>
        <footer>TIDAL LEDGER <span>·</span> EARLY PREVIEW <span className="footer-right">Good books. Clear thinking.</span></footer>
      </div> : <div className="content"><div className="page-heading"><div className="eyebrow">WORKSPACE</div><h1>{section}</h1><p>This part of Tidal Ledger is still growing.</p></div><div className="empty-state"><div className="empty-icon">✳</div><div className="badge">NOT AVAILABLE YET</div><h2>{section} is coming later</h2><p>No {section.toLowerCase()} features or company data are available in this preview.</p><button className="text-button" onClick={() => setSection('Overview')}>← Back to overview</button></div></div>}
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
