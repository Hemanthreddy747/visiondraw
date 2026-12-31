import { useState } from 'react'
import { navigate } from './router'

const currentYear = new Date().getFullYear()

const navItems = [
  { label: 'Features', href: '#features' },
  { label: 'How it works', href: '#how-it-works' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQ', href: '#faq' },
  { label: 'Draw', href: '/draw', isRoute: true },
  { label: 'ESP32 Cam', href: '/esp-cam', isRoute: true },
]

const features = [
  {
    icon: InfinityIcon,
    title: 'Infinite canvas',
    text: 'Zoom out to see the whole picture or zoom in on a single detail. Your workspace grows with every idea.',
  },
  {
    icon: UsersIcon,
    title: 'Real-time collaboration',
    text: 'Draw, comment, and move things together with live cursors and presence. No refresh, no merge conflicts.',
  },
  {
    icon: ShapesIcon,
    title: 'Smart shapes & connectors',
    text: 'Snap-to-grid alignment, auto-routing arrows, and templates that keep diagrams neat without the busywork.',
  },
  {
    icon: ShareIcon,
    title: 'Share in one click',
    text: 'Send a read-only link, invite editors, or embed your board anywhere. Permissions stay in your control.',
  },
  {
    icon: HistoryIcon,
    title: 'Time-travel history',
    text: 'Every change is saved automatically. Rewind to any moment and branch a new direction whenever you like.',
  },
  {
    icon: DevicesIcon,
    title: 'Works everywhere',
    text: 'Start on your laptop, refine on a tablet, and present from your phone. Boards stay perfectly in sync.',
  },
]

const steps = [
  {
    title: 'Open a blank board',
    text: 'Start from a clean canvas or pick a template for flowcharts, wireframes, mind maps, and retros.',
  },
  {
    title: 'Sketch it out together',
    text: 'Invite your team with a link. Drop in shapes, notes, and images while everyone sees changes live.',
  },
  {
    title: 'Turn it into a decision',
    text: 'Vote, comment, and export a crisp PNG, PDF, or SVG to move the work forward.',
  },
]

const plans = [
  {
    name: 'Free',
    description: 'For solo thinkers and quick sketches.',
    monthly: 0,
    yearly: 0,
    cta: 'Start for free',
    featured: false,
    perks: [
      '3 active boards',
      'Basic shapes and connectors',
      'Up to 2 collaborators',
      'PNG export',
    ],
  },
  {
    name: 'Pro',
    description: 'For designers and teams who sketch every day.',
    monthly: 12,
    yearly: 9,
    cta: 'Start 14-day free trial',
    featured: true,
    perks: [
      'Unlimited boards',
      'All templates and smart shapes',
      'Unlimited collaborators',
      'Version history and PDF / SVG export',
      'Custom color themes',
    ],
  },
  {
    name: 'Team',
    description: 'For organizations building together at scale.',
    monthly: 24,
    yearly: 18,
    cta: 'Contact sales',
    featured: false,
    perks: [
      'Everything in Pro',
      'Shared team library',
      'Roles and permissions',
      'SSO and audit log',
      'Priority support',
    ],
  },
]

const faqs = [
  {
    question: 'Do I need an account to try VisionDraw?',
    answer:
      'No. You can open a board and start sketching right away. Create a free account only when you want to save your work or invite collaborators.',
  },
  {
    question: 'Can I use VisionDraw with my whole team?',
    answer:
      'Yes. Share a link to invite editors or viewers, and work on the same board at the same time. Larger teams can manage access with roles and SSO on the Team plan.',
  },
  {
    question: 'What can I export my boards as?',
    answer:
      'Export to PNG, PDF, or SVG. Pro and Team plans also support high-resolution exports and embedding boards in docs and websites.',
  },
  {
    question: 'Is my work saved automatically?',
    answer:
      'Every edit is saved in real time, and Pro and Team plans include full version history so you can restore an earlier state at any point.',
  },
  {
    question: 'Can I change or cancel my plan later?',
    answer:
      'Anytime. Upgrade, downgrade, or cancel from your account settings with no long-term commitment.',
  },
]

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
        <path
          d="M6 17.5C8 10.5 11.5 6.5 19 4.5C16.8 12.5 13.2 16.5 6 17.5Z"
          fill="white"
        />
        <circle cx="17" cy="6.5" r="1.8" fill="white" />
      </svg>
    </span>
  )
}

function CheckIcon() {
  return (
    <svg
      className="check"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m5 13 4 4L19 7" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function ArrowIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14m-6-6 6 6-6 6" />
    </svg>
  )
}

function InfinityIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6.5 8a4 4 0 1 0 0 8c2.8 0 4.2-4 5.5-4s2.7 4 5.5 4a4 4 0 1 0 0-8c-2.8 0-4.2 4-5.5 4S9.3 8 6.5 8Z" />
    </svg>
  )
}

function UsersIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 20v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  )
}

function ShapesIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="9" height="9" rx="2" />
      <circle cx="16.5" cy="16.5" r="4.5" />
      <path d="M14 3h7v7h-7z" />
    </svg>
  )
}

function ShareIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.6 13.5 6.8 4M8.6 10.5l6.8-4" />
    </svg>
  )
}

function HistoryIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </svg>
  )
}

function DevicesIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="4" width="14" height="11" rx="2" />
      <path d="M8 19h14M16 15v4" />
      <rect x="17" y="8" width="5" height="8" rx="1" />
    </svg>
  )
}

function Header() {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <header className="header">
      <div className="container">
        <nav className="nav" aria-label="Main navigation">
          <a
            className="brand"
            href="#/"
            onClick={(event) => {
              event.preventDefault()
              navigate('/')
            }}
          >
            <BrandMark />
            VisionDraw
          </a>

          <div className="nav-links">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={
                  item.isRoute
                    ? (event) => {
                        event.preventDefault()
                        navigate(item.href)
                      }
                    : undefined
                }
              >
                {item.label}
              </a>
            ))}
          </div>

          <div className="nav-actions">
            <a className="btn btn-ghost" href="#pricing">
              Log in
            </a>
            <a
              className="btn btn-primary"
              href="#/draw"
              onClick={(event) => {
                event.preventDefault()
                navigate('/draw')
              }}
            >
              Start drawing
            </a>
            <button
              type="button"
              className="menu-toggle"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                {menuOpen ? (
                  <path d="M6 6l12 12M18 6 6 18" />
                ) : (
                  <path d="M4 7h16M4 12h16M4 17h16" />
                )}
              </svg>
            </button>
          </div>
        </nav>

        <div className={`mobile-menu${menuOpen ? ' open' : ''}`}>
          {navItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={(event) => {
                setMenuOpen(false)
                if (item.isRoute) {
                  event.preventDefault()
                  navigate(item.href)
                }
              }}
            >
              {item.label}
            </a>
          ))}
          <a
            className="btn btn-primary"
            href="#/draw"
            onClick={(event) => {
              event.preventDefault()
              setMenuOpen(false)
              navigate('/draw')
            }}
          >
            Start drawing
          </a>
        </div>
      </div>
    </header>
  )
}

function CanvasMockup() {
  return (
    <div className="canvas-frame" aria-label="Preview of the VisionDraw canvas">
      <div className="canvas-topbar">
        <div className="window-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <span className="canvas-title">Q4 Product Roadmap · Shared board</span>
        <div className="collab-avatars" aria-label="3 collaborators">
          <span className="avatar" style={{ background: '#6366f1' }}>
            AR
          </span>
          <span className="avatar" style={{ background: '#ec4899' }}>
            MK
          </span>
          <span className="avatar" style={{ background: '#10b981' }}>
            JL
          </span>
        </div>
      </div>

      <div className="canvas-body">
        <div className="canvas-toolbar" aria-hidden="true">
          <span className="tool active">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="m5 3 14 9-6 1-3 6-5-16Z" />
            </svg>
          </span>
          <span className="tool">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 20h4L20 8l-4-4L4 16v4Z" />
            </svg>
          </span>
          <span className="tool">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="4" y="4" width="16" height="16" rx="3" />
            </svg>
          </span>
          <span className="tool">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M5 6h14M12 6v13" />
            </svg>
          </span>
          <span className="tool">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="4" y="4" width="16" height="16" rx="2" />
            </svg>
          </span>
        </div>

        <div className="board">
          <svg className="board-lines" viewBox="0 0 600 370" fill="none" aria-hidden="true">
            <path
              d="M220 80 H270 V70 H300"
              stroke="#b9b9f5"
              strokeWidth="2"
              strokeDasharray="5 5"
            />
            <path d="M300 70 H270 V245 H240" stroke="#dbc4f7" strokeWidth="2" strokeDasharray="5 5" />
            <circle cx="220" cy="80" r="4" fill="#6366f1" />
            <circle cx="300" cy="70" r="4" fill="#a855f7" />
            <circle cx="240" cy="245" r="4" fill="#a855f7" />
          </svg>

          <div className="board-node node-1">
            <div className="node-label">Discover</div>
            <div className="node-title">User interviews</div>
            <p className="node-text">12 sessions distilled into 4 core needs</p>
          </div>

          <div className="board-node node-2">
            <div className="node-label">Define</div>
            <div className="node-title">Canvas v2 scope</div>
            <p className="node-text">Live cursors, templates, faster export</p>
          </div>

          <div className="board-node node-3">
            <div className="node-label">Ship</div>
            <div className="node-title">Beta release</div>
            <p className="node-text">Invite 50 design teams · Week 6</p>
          </div>

          <div className="board-node node-4">
            <div className="node-label">Note · Maya</div>
            <p className="node-text">Let's prototype the connector tool first 👀</p>
          </div>

          <span className="cursor-tag" style={{ left: 210, top: 140 }}>
            Alex
          </span>
          <span className="cursor-tag second" style={{ left: 470, top: 290 }}>
            Maya
          </span>
        </div>
      </div>
    </div>
  )
}

function Hero() {
  return (
    <section className="hero" id="top">
      <div className="container hero-inner">
        <span className="eyebrow">
          <span className="dot" />
          New · VisionDraw 2.0 is here
        </span>
        <h1>
          Where ideas become <span className="gradient-text">something you can see.</span>
        </h1>
        <p className="hero-sub">
          An infinite canvas for sketches, diagrams, and team brainstorming. Think visually,
          collaborate in real time, and turn messy ideas into clear decisions.
        </p>
        <div className="hero-cta">
          <a
            className="btn btn-primary btn-lg"
            href="#/draw"
            onClick={(event) => {
              event.preventDefault()
              navigate('/draw')
            }}
          >
            Start drawing free <ArrowIcon />
          </a>
          <a className="btn btn-secondary btn-lg" href="#how-it-works">
            See how it works
          </a>
        </div>
        <p className="hero-note">Free forever plan · No credit card required</p>
        <CanvasMockup />
      </div>
    </section>
  )
}

function LogoStrip() {
  return (
    <section className="logos" aria-label="Teams using VisionDraw">
      <div className="container">
        <p className="logos-label">The creative workspace for teams at</p>
        <div className="logo-row">
          <span>Northstar</span>
          <span>LOOMLY</span>
          <span>Arcade</span>
          <span>Fieldwork</span>
          <span>Kite</span>
        </div>
      </div>
    </section>
  )
}

function Features() {
  return (
    <section className="section" id="features">
      <div className="container">
        <div className="section-head">
          <p className="section-label">Features</p>
          <h2 className="section-title">Everything your ideas need to take shape</h2>
          <p className="section-desc">
            A lightweight whiteboard with the power to handle your biggest projects — from a
            napkin sketch to a full product plan.
          </p>
        </div>

        <div className="features-grid">
          {features.map(({ icon: Icon, title, text }) => (
            <article className="feature-card" key={title}>
              <div className="feature-icon">
                <Icon />
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function HowItWorks() {
  return (
    <section className="section how" id="how-it-works">
      <div className="container">
        <div className="section-head">
          <p className="section-label">How it works</p>
          <h2 className="section-title">From blank canvas to shared clarity in minutes</h2>
          <p className="section-desc">No setup, no plugins, no learning curve.</p>
        </div>

        <div className="steps-grid">
          {steps.map((step, index) => (
            <article className="step-card" key={step.title}>
              <span className="step-number">{index + 1}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function Testimonial() {
  return (
    <section className="section">
      <div className="container">
        <div className="quote-box">
          <div className="quote-stars" aria-label="5 out of 5 stars">
            ★★★★★
          </div>
          <blockquote>
            “VisionDraw replaced three different tools for us. We sketch the flow, vote on it
            together, and leave the meeting with something everyone actually understands.”
          </blockquote>
          <p className="quote-author">
            <strong>Priya Nair</strong> · Head of Product, Northstar
          </p>
        </div>

        <div className="stats-row">
          <div className="stat">
            <strong>120k+</strong>
            <span>boards created</span>
          </div>
          <div className="stat">
            <strong>4,000+</strong>
            <span>teams collaborating</span>
          </div>
          <div className="stat">
            <strong>99.9%</strong>
            <span>uptime</span>
          </div>
        </div>
      </div>
    </section>
  )
}

function Pricing() {
  const [yearly, setYearly] = useState(false)

  return (
    <section className="section how" id="pricing">
      <div className="container">
        <div className="section-head">
          <p className="section-label">Pricing</p>
          <h2 className="section-title">Simple pricing that scales with your ideas</h2>
          <p className="section-desc">Start free. Upgrade only when your team needs more room.</p>
        </div>

        <div className="billing-toggle" role="group" aria-label="Billing period">
          <button
            type="button"
            className={!yearly ? 'active' : ''}
            onClick={() => setYearly(false)}
          >
            Monthly
          </button>
          <button
            type="button"
            className={yearly ? 'active' : ''}
            onClick={() => setYearly(true)}
          >
            Yearly <span className="save-badge">Save 25%</span>
          </button>
        </div>

        <div className="pricing-grid">
          {plans.map((plan) => (
            <article
              className={`price-card${plan.featured ? ' featured' : ''}`}
              key={plan.name}
            >
              {plan.featured && <span className="popular-badge">Most popular</span>}
              <h3 className="plan-name">{plan.name}</h3>
              <p className="plan-desc">{plan.description}</p>
              <div className="plan-price">
                ${yearly ? plan.yearly : plan.monthly}
                <span> / user / month</span>
              </div>
              <a
                className={`btn ${plan.featured ? 'btn-primary' : 'btn-secondary'}`}
                href="#get-started"
              >
                {plan.cta}
              </a>
              <ul className="plan-features">
                {plan.perks.map((perk) => (
                  <li key={perk}>
                    <CheckIcon />
                    {perk}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

function Faq() {
  const [openIndex, setOpenIndex] = useState(0)

  return (
    <section className="section" id="faq">
      <div className="container">
        <div className="section-head">
          <p className="section-label">FAQ</p>
          <h2 className="section-title">Questions, answered</h2>
        </div>

        <div className="faq-list">
          {faqs.map((item, index) => (
            <div className={`faq-item${openIndex === index ? ' open' : ''}`} key={item.question}>
              <button
                type="button"
                className="faq-question"
                aria-expanded={openIndex === index}
                onClick={() => setOpenIndex(openIndex === index ? -1 : index)}
              >
                {item.question}
                <PlusIcon />
              </button>
              {openIndex === index && <p className="faq-answer">{item.answer}</p>}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function FinalCta() {
  return (
    <section className="cta-band" id="get-started">
      <div className="container">
        <h2>Your next great idea starts with a blank canvas.</h2>
        <p>
          Join thousands of teams turning rough sketches into shared understanding. Free to start,
          ready in seconds.
        </p>
        <div className="hero-cta">
          <a
            className="btn btn-primary btn-lg"
            href="#/draw"
            onClick={(event) => {
              event.preventDefault()
              navigate('/draw')
            }}
          >
            Open camera &amp; scan <ArrowIcon />
          </a>
          <a className="btn btn-secondary btn-lg" href="#features">
            Explore features
          </a>
        </div>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div className="footer-about">
            <a
              className="brand"
              href="#/"
              onClick={(event) => {
                event.preventDefault()
                navigate('/')
              }}
            >
              <BrandMark />
              VisionDraw
            </a>
            <p>A visual workspace for teams who think out loud and build together.</p>
          </div>

          <div className="footer-cols">
            <div className="footer-col">
              <h4>Product</h4>
              <ul>
                <li><a href="#features">Features</a></li>
                <li><a href="#pricing">Pricing</a></li>
                <li><a href="#how-it-works">How it works</a></li>
              </ul>
            </div>
            <div className="footer-col">
              <h4>Resources</h4>
              <ul>
                <li><a href="#faq">FAQ</a></li>
                <li>
                  <a
                    href="#/draw"
                    onClick={(event) => {
                      event.preventDefault()
                      navigate('/draw')
                    }}
                  >
                    Draw &amp; scan
                  </a>
                </li>
                <li><a href="#top">Templates</a></li>
              </ul>
            </div>
            <div className="footer-col">
              <h4>Company</h4>
              <ul>
                <li><a href="#top">About</a></li>
                <li><a href="#top">Careers</a></li>
                <li><a href="#top">Contact</a></li>
              </ul>
            </div>
          </div>
        </div>

        <div className="footer-bottom">
          <span>© {currentYear} VisionDraw. All rights reserved.</span>
          <span>Privacy · Terms</span>
        </div>
      </div>
    </footer>
  )
}

export default function App() {
  return (
    <>
      <Header />
      <main>
        <Hero />
        <LogoStrip />
        <Features />
        <HowItWorks />
        <Testimonial />
        <Pricing />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </>
  )
}
