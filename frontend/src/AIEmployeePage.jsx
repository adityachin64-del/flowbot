import { useEffect } from "react";
import "./AIEmployeePage.css";

function EmployeeIllustration() {
  return (
    <div className="ae-visual" aria-label="Illustration of an AI employee answering a customer and capturing a lead">
      <div className="ae-visual-glow" />
      <div className="ae-orbit ae-orbit-one" />
      <div className="ae-orbit ae-orbit-two" />
      <div className="ae-chat-window">
        <div className="ae-chat-top">
          <span className="ae-window-dots"><i /><i /><i /></span>
          <span className="ae-chat-title"><span className="ae-live-dot" /> FlowBot AI Employee</span>
          <span className="ae-menu-dots">•••</span>
        </div>
        <div className="ae-chat-body">
          <div className="ae-message ae-customer"><span className="ae-avatar ae-customer-avatar">J</span><div><small>Customer · just now</small><p>Hi! Do you have plans for a small team?</p></div></div>
          <div className="ae-message ae-assistant"><span className="ae-avatar ae-bot-avatar">✦</span><div><small>AI Employee · replying</small><p>Absolutely! I can help you find the right plan. How many people are on your team?</p></div></div>
          <div className="ae-typing"><span /><span /><span /> <small>AI is thinking</small></div>
          <div className="ae-message ae-customer ae-customer-follow"><span className="ae-avatar ae-customer-avatar">J</span><div><small>Customer</small><p>About 8 people. What would it cost?</p></div></div>
          <div className="ae-message ae-assistant ae-assistant-next"><span className="ae-avatar ae-bot-avatar">✦</span><div><small>AI Employee</small><p>Great! I can help with that. Are you mainly looking for customer support, sales, or both?</p></div></div>
          <div className="ae-message ae-customer ae-customer-next"><span className="ae-avatar ae-customer-avatar">J</span><div><small>Customer</small><p>Both. We get lots of WhatsApp enquiries after hours.</p></div></div>
          <div className="ae-message ae-assistant ae-assistant-close"><span className="ae-avatar ae-bot-avatar">✦</span><div><small>AI Employee · lead qualified</small><p>That's a great fit. I can answer FAQs, capture interested leads and bring your team in when needed. Would you like a quick demo?</p></div></div>
        </div>
        <div className="ae-chat-input"><span>Message your AI employee…</span><b>↑</b></div>
      </div>
      <div className="ae-lead-card">
        <div className="ae-lead-icon">✓</div><div><small>NEW LEAD CAPTURED</small><b>Jordan Miller</b><span>Team of 8 · Interested</span></div><span className="ae-lead-check">✓</span>
      </div>
      <div className="ae-availability"><span /> Always on <b>24/7</b></div>
      <svg className="ae-sparkle ae-sparkle-one" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 1 19.5 12.5 31 16l-11.5 3.5L16 31l-3.5-11.5L1 16l11.5-3.5z" /></svg>
      <svg className="ae-sparkle ae-sparkle-two" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 1 19.5 12.5 31 16l-11.5 3.5L16 31l-3.5-11.5L1 16l11.5-3.5z" /></svg>
    </div>
  );
}

export default function AIEmployeePage() {
  useEffect(() => {
    const previousTitle = document.title;
    const description = document.querySelector('meta[name="description"]');
    const canonical = document.querySelector('link[rel="canonical"]');
    const oldDescription = description?.getAttribute("content");
    const oldCanonical = canonical?.getAttribute("href");
    document.title = "AI Employee for Customer Support, Sales & Lead Capture | FlowBot";
    if (description) description.setAttribute("content", "Meet your FlowBot AI Employee: answer customer questions, qualify leads and support your business around the clock with AI-powered WhatsApp conversations.");
    if (canonical) canonical.setAttribute("href", "https://flochatbot.com/ai-employee");
    return () => {
      document.title = previousTitle;
      if (description && oldDescription) description.setAttribute("content", oldDescription);
      if (canonical && oldCanonical) canonical.setAttribute("href", oldCanonical);
    };
  }, []);

  return (
    <main className="ae-page">
      <header className="ae-header">
        <a className="ae-brand" href="/" aria-label="FlowBot home"><span className="ae-brand-mark">F</span><span>FlowBot</span></a>
        <nav className="ae-nav" aria-label="Main navigation"><a href="/#features">Features</a><a href="/#pricing">Pricing</a><a href="/app">Log in</a></nav>
        <a className="ae-header-cta" href="/app">Get started <span>↗</span></a>
      </header>

      <section className="ae-hero">
        <div className="ae-hero-copy">
          <div className="ae-eyebrow"><span /> YOUR BUSINESS, ALWAYS ON</div>
          <h1>Meet your new<br /><em>AI Employee.</em></h1>
          <p className="ae-hero-lead">Not just another chatbot. An AI-powered teammate that talks to customers, answers questions, qualifies leads and helps move conversations forward — even while you sleep.</p>
          <div className="ae-hero-actions"><a className="ae-primary" href="/app">Build your AI Employee <span>→</span></a><a className="ae-text-link" href="#how-it-works">See how it works <span>↓</span></a></div>
          <div className="ae-proof"><span className="ae-proof-check">✓</span> Set up with your business knowledge <span className="ae-proof-divider">·</span> Works around the clock</div>
        </div>
        <EmployeeIllustration />
      </section>

      <section className="ae-trust-strip" aria-label="AI Employee capabilities"><span>BUILT TO HELP YOUR BUSINESS</span><b>Customer support</b><i /><b>Lead qualification</b><i /><b>Sales conversations</b><i /><b>Human handoff</b></section>

      <section className="ae-section" id="features">
        <div className="ae-section-heading"><div className="ae-eyebrow">MORE THAN AUTOMATED REPLIES</div><h2>Give every customer<br />a helpful first response.</h2><p>Your AI Employee can handle the repetitive conversations while your team focuses on the work that needs a human touch.</p></div>
        <div className="ae-feature-grid">
          <article className="ae-feature"><span className="ae-feature-icon">✦</span><h3>Answer questions</h3><p>Use your business information to respond to product, service, pricing and common support questions.</p></article>
          <article className="ae-feature"><span className="ae-feature-icon">◎</span><h3>Qualify new leads</h3><p>Ask relevant questions, understand customer needs and collect useful contact details.</p></article>
          <article className="ae-feature"><span className="ae-feature-icon">↗</span><h3>Support sales</h3><p>Guide interested customers to the next step, share relevant details and help them make a decision.</p></article>
          <article className="ae-feature"><span className="ae-feature-icon">⇄</span><h3>Bring in a human</h3><p>Hand conversations to your team when a customer needs personal attention or a human decision.</p></article>
        </div>
      </section>

      <section className="ae-how" id="how-it-works">
        <div className="ae-how-copy"><div className="ae-eyebrow">SIMPLE TO GET STARTED</div><h2>Teach it about your business.<br /><em>Let it do the talking.</em></h2><p>Set up an AI Employee inside FlowBot, give it the information and instructions it needs, then connect your supported messaging channel.</p><a className="ae-primary" href="/app">Create your AI Employee <span>→</span></a></div>
        <div className="ae-steps">
          <div className="ae-step"><span>01</span><div><b>Add your business knowledge</b><p>Share the details, FAQs and guidance your AI Employee should use.</p></div></div>
          <div className="ae-step"><span>02</span><div><b>Choose how it should help</b><p>Set its role, tone, instructions and when it should involve your team.</p></div></div>
          <div className="ae-step"><span>03</span><div><b>Connect and get to work</b><p>Test conversations, connect your provider and start helping customers.</p></div></div>
        </div>
      </section>

      <section className="ae-bottom-cta"><div className="ae-eyebrow">READY WHEN YOU ARE</div><h2>Your next great teammate<br />could be an AI Employee.</h2><p>Build one for your business with FlowBot.</p><a className="ae-primary ae-primary-light" href="/app">Get started with FlowBot <span>→</span></a></section>
      <footer className="ae-footer"><a className="ae-brand" href="/"><span className="ae-brand-mark">F</span><span>FlowBot</span></a><span>Build better customer conversations.</span><a href="/app">Open FlowBot ↗</a></footer>
    </main>
  );
}
