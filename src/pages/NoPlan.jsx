import { Link } from "react-router-dom";
import { SiteNav } from "../components/SiteNav";
import { APP_STORE_URL } from "../lib/appStore";
import { SiteFooter } from "../components/SiteFooter";
import { InfluencerReel } from "../components/InfluencerReel";
import { ParallaxBand } from "../components/ParallaxBand";
import { INFLUENCERS } from "../data/influencers";
import { summarize, statusLabel } from "../lib/roadmap";
import { useRoadmap } from "../lib/useRoadmap";
import { useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import "../css/noplan.css";

const HIGHLIGHTS = [
  {
    mark: "AI",
    title: "Scan equipment, get exercises.",
    body: "Point your camera at what you have.",
  },
  {
    mark: (
      <svg className="np-mark-icon" viewBox="0 0 34 34" aria-hidden="true">
        <path d="M5 11h24M23 5l6 6-6 6" />
        <path d="M29 23H5M11 17l-6 6 6 6" />
      </svg>
    ),
    title: "Swap and edit on the go.",
    body: "Change an exercise mid-workout.",
  },
  {
    mark: "270",
    title: "Pick from 270. Or add your own.",
    body: "Search by name, muscle, or equipment.",
  },
  {
    mark: (
      <svg className="np-mark-icon np-rings" viewBox="0 0 34 34" aria-hidden="true">
        <circle cx="17" cy="17" r="15" pathLength="100" strokeDasharray="78 100" />
        <circle cx="17" cy="17" r="10" pathLength="100" strokeDasharray="62 100" />
        <circle cx="17" cy="17" r="5" pathLength="100" strokeDasharray="88 100" />
      </svg>
    ),
    title: "Apple Health integration.",
    body: "Workouts sync with Apple Health and Apple Fitness.",
  },
  {
    mark: (
      <svg className="np-mark-icon" viewBox="0 0 34 34" aria-hidden="true">
        <circle cx="17" cy="10" r="6" />
        <path d="M6 32a11 11 0 0 1 22 0" />
      </svg>
    ),
    title: "No account.",
    body: "Your data stays on your iPhone.",
  },
];

const TECH = [
  { name: "SwiftUI", desc: "Native iOS UI, built the way Apple intended — fast, fluid, and at home on the platform." },
  { name: "SwiftData", desc: "On-device persistence. No account, no server, no sync. Your history stays on your iPhone." },
  { name: "On-device AI, Claude or ChatGPT", desc: "You pick the model. Apple's on-device model is the default and keeps everything on your iPhone; Claude or ChatGPT run with your own API key. They power equipment scanning, exercise suggestions, and workout plans built around your profile." },
  { name: "HealthKit", desc: "Integrates with Apple Health and reads completed workouts from Apple Watch, so closing a ring logs the session for you." },
];

// Hero screen recording (Cloudinary). Until `src` is set, the hero shows the static mockup.
const HERO_VIDEO = {
  src: "https://res.cloudinary.com/dvhlgdwdh/video/upload/f_auto,q_auto/v1797729367/hero_video_16x9_v4.mp4",
  poster: "https://res.cloudinary.com/dvhlgdwdh/video/upload/so_1,w_1280/v1797729367/hero_video_16x9_v4.jpg",
};

// AI section screenshots (Cloudinary). Empty `src` falls back to a placeholder mockup.
const AI_SCREENS = {
  before: { src: "https://res.cloudinary.com/dvhlgdwdh/image/upload/f_auto,q_auto,w_600/v1791587237/before_scanning_zq1jf3.png", alt: "noplan before scanning equipment" },
  after: { src: "https://res.cloudinary.com/dvhlgdwdh/image/upload/f_auto,q_auto,w_600/v1791587237/after_scanning_fcmqdd.png", alt: "noplan exercise suggestions after scanning equipment" },
};

function Phone({ small, media, children }) {
  return (
    <div className={small ? "np-phone np-phone--sm" : "np-phone"}>
      <div className={media ? "np-screen np-screen--media" : "np-screen"}>
        {!media && <div className="np-island" />}
        {children}
      </div>
    </div>
  );
}

Phone.propTypes = {
  small: PropTypes.bool,
  media: PropTypes.bool,
  children: PropTypes.node.isRequired,
};

export function NoPlan() {
  // Bundled list on first render (matches the pre-rendered HTML), then the live list.
  const { items: roadmapItems } = useRoadmap();
  const summary = useMemo(() => summarize(roadmapItems), [roadmapItems]);
  const heroVideoRef = useRef(null);
  const [soundOn, setSoundOn] = useState(false);

  // The hero video has a music track. It starts muted (required for autoplay); a tap or
  // click on the video, or the speaker button, toggles sound.
  const toggleHeroSound = () => {
    const video = heroVideoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setSoundOn(!video.muted);
    if (video.paused) video.play().catch(() => {});
  };

  // React doesn't reliably set the `muted` attribute, which blocks autoplay in some
  // browsers. Force it, then play only while the video is on screen.
  useEffect(() => {
    const video = heroVideoRef.current;
    if (!video) return undefined;

    video.muted = true;
    if (!("IntersectionObserver" in window)) {
      video.play().catch(() => {});
      return undefined;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) video.play().catch(() => {});
        else video.pause();
      },
      { threshold: 0.25 }
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, []);

  // Arriving from another page with a hash (e.g. /#highlights from the footer): the browser
  // looks for the anchor before React renders it, so scroll once the page exists.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  useEffect(() => {
    const targets = document.querySelectorAll(".np-reveal");

    if (!("IntersectionObserver" in window)) {
      targets.forEach((el) => el.classList.add("np-in"));
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("np-in");
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -12% 0px" }
    );

    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="np-root">
      <SiteNav />

      {/* ── Hero ── */}
      <section className="np-section np-hero">
        <div className="np-inner np-inner--center">
          <p className="np-eyebrow">noplan</p>
          <h1 className="np-heading np-heading--hero">
            No plan.<br />Build and swap as you go.
          </h1>
          <p className="np-hero-sub">
            A distraction-free, AI-powered fitness tracker that helps you build and
            refine your workout plans and stick to a daily routine.
          </p>
          <div className="np-cta-row">
            <a href={APP_STORE_URL} className="np-pill np-pill--solid np-pill--lg">Download on the App Store</a>
            <a href="#highlights" className="np-pill np-pill--ghost np-pill--lg np-hero-secondary">Get the highlights</a>
            <a href="#privacy" className="np-pill np-pill--ghost np-pill--lg np-hero-secondary">How your data is handled</a>
          </div>
          <div className="np-split-media">
            {HERO_VIDEO.src ? (
              <div className="np-hero-frame">
                <video
                  ref={heroVideoRef}
                  className="np-screen-video"
                  src={HERO_VIDEO.src}
                  poster={HERO_VIDEO.poster || undefined}
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  onClick={toggleHeroSound}
                  aria-label="noplan app walkthrough: logging a workout, building a plan, and AI suggestions"
                />
                <button
                  type="button"
                  className="np-sound-btn"
                  onClick={toggleHeroSound}
                  aria-pressed={soundOn}
                  aria-label={soundOn ? "Mute video" : "Unmute video"}
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
                    {soundOn ? (
                      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
                    ) : (
                      <path d="m16 9 5 6m0-6-5 6" />
                    )}
                  </svg>
                </button>
              </div>
            ) : (
              <Phone>
                <p className="np-screen-title">This week</p>
                <div className="np-ring-row">
                  <div className="np-ring" />
                  <p className="np-ring-stat"><b>4 sessions</b>2 pull · 1 legs · 1 run</p>
                </div>
                <div className="np-nudge">
                  <p className="np-nudge-label">Suggested</p>
                  <p className="np-nudge-text">You haven&apos;t trained legs in five days. Want to slot it in tomorrow?</p>
                </div>
                <div className="np-row">
                  <span className="np-row-name">Pull day</span>
                  <span className="np-row-meta">Today</span>
                </div>
                <div className="np-row">
                  <span className="np-row-name">Easy run</span>
                  <span className="np-row-meta">Sun</span>
                </div>
                <div className="np-row">
                  <span className="np-row-name">Push day</span>
                  <span className="np-row-meta">Sat</span>
                </div>
              </Phone>
            )}
          </div>
        </div>
      </section>

      <ParallaxBand src="/images/gym/platform.jpg" />

      {/* ── Why ── */}
      <section className="np-section np-section--alt" id="why">
        <div className="np-inner np-inner--center np-reveal">
          <h2 className="np-heading">Why no plan?</h2>
          <p className="np-body">
            noplan challenges the idea that you need to stick to one plan and grind
            through the same exercises every day to make progress. Yes, you&apos;ve got
            to follow the basics, but you can also keep it fun and exciting.
          </p>
          <p className="np-body">
            After almost 18 years in the gym, I found myself wanting to try more
            exercises or change up the ones I already do. Instead of a two-arm dumbbell
            bench press, maybe do it with one arm, or on an incline or decline bench. No app
            on the market gave me that experience and flexibility.
          </p>
        </div>
      </section>

      {/* ── Design ── */}
      <section className="np-section">
        <div className="np-inner np-split np-split--flip np-reveal">
          <div>
            <p className="np-eyebrow">Design</p>
            <h2 className="np-heading">Clean and minimalistic.</h2>
            <p className="np-body">
              A minimalistic, Apple-like design that&apos;s easy to navigate, so you
              never get distracted or overwhelmed. Only what you need.
            </p>
            <ul className="np-body np-points">
              <li>Dark and light mode support</li>
              <li>Only 3 tabs: Profile, Activity, Workouts</li>
              <li>Easy to add or swap exercises on the fly</li>
              <li>
                <strong>No accounts, no quizzes</strong>
              </li>
            </ul>
          </div>
          <div className="np-split-media">
            <Phone small media>
              <img
                className="np-screen-video"
                src="https://res.cloudinary.com/dvhlgdwdh/image/upload/f_auto,q_auto,w_600/v1791586984/clean_design_exercise_view_agcux5.png"
                alt="noplan exercise view: a clean, minimal workout screen"
                loading="lazy"
              />
            </Phone>
          </div>
        </div>
      </section>

      <ParallaxBand src="/images/gym/rings.jpg" />

      {/* ── AI suggestions ── */}
      <section className="np-section np-section--alt">
        <div className="np-inner np-split np-reveal">
          <div>
            <p className="np-eyebrow">AI</p>
            <h2 className="np-heading">Powered by AI.</h2>
            <p className="np-body">
              Optionally, use AI to help build your profile, create or adjust your
              workout plans, learn how to use equipment, and analyze your progress to
              discover gaps.
            </p>
            <p className="np-body">Scan equipment and get suggested exercises.</p>
            <p className="np-body">
              Chats share context from your profile, your progress, and previous
              conversations.
            </p>
          </div>
          <div className="np-split-media np-phone-pair">
            <figure className="np-phone-fig">
              {AI_SCREENS.before.src ? (
                <Phone small media>
                  <img
                    className="np-screen-video"
                    src={AI_SCREENS.before.src}
                    alt={AI_SCREENS.before.alt}
                    loading="lazy"
                  />
                </Phone>
              ) : (
                <Phone small>
                  <p className="np-screen-title">Scan</p>
                  <div className="np-nudge">
                    <p className="np-nudge-label">Equipment</p>
                    <p className="np-nudge-text">Point your camera at what you have.</p>
                  </div>
                </Phone>
              )}
              <figcaption className="np-phone-cap">Before scanning</figcaption>
            </figure>
            <figure className="np-phone-fig">
              {AI_SCREENS.after.src ? (
                <Phone small media>
                  <img
                    className="np-screen-video"
                    src={AI_SCREENS.after.src}
                    alt={AI_SCREENS.after.alt}
                    loading="lazy"
                  />
                </Phone>
              ) : (
                <Phone small>
                  <p className="np-screen-title">Suggested</p>
                  <div className="np-row">
                    <span className="np-row-name">Dumbbell press</span>
                  </div>
                  <div className="np-row">
                    <span className="np-row-name">Goblet squat</span>
                  </div>
                </Phone>
              )}
              <figcaption className="np-phone-cap">After scanning</figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* ── AI influencers (parody, clearly labelled) ── */}
      <InfluencerReel influencers={INFLUENCERS} />

      {/* ── Highlights ── */}
      <section className="np-section" id="highlights">
        <div className="np-inner">
          <h2 className="np-heading np-reveal">Get the highlights.</h2>
          <div className="np-rail">
            {HIGHLIGHTS.map(({ mark, title, body }) => (
              <article key={title} className="np-card">
                <p className="np-card-mark">{mark}</p>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <ParallaxBand src="/images/gym/dumbbells.jpg" />

      {/* ── Privacy ── */}
      <section className="np-section np-section--alt" id="privacy">
        <div className="np-inner np-inner--center np-reveal">
          <p className="np-eyebrow">On-device</p>
          <h2 className="np-heading">Your data stays yours.</h2>
          <p className="np-body">
            There is no account to create and no cloud to sync with. Every session you
            log is written to SwiftData on your iPhone. Nothing to breach, nothing to
            sell, nothing to export to an advertiser.
          </p>
          <p className="np-body">
            AI runs on-device by default. If you switch to Claude or ChatGPT, only what
            the AI needs to answer goes to that provider, with your own key. Apple Health
            data never leaves your iPhone.
          </p>
          <p className="np-body">
            <Link to="/privacy" className="np-link">Read the privacy policy</Link>
          </p>
        </div>
      </section>

      {/* ── Stats ── */}
      <section className="np-section">
        <div className="np-inner np-stats np-reveal">
          <div>
            <p className="np-stat-num">270</p>
            <p className="np-stat-label">exercises built in</p>
          </div>
          <div>
            <p className="np-stat-num">0</p>
            <p className="np-stat-label">accounts, passwords, or servers</p>
          </div>
          <div>
            <p className="np-stat-num">100%</p>
            <p className="np-stat-label">of your history stored on device</p>
          </div>
        </div>
      </section>

      <ParallaxBand src="/images/gym/barbell.jpg" />

      {/* ── Tech ── */}
      <section className="np-section np-section--alt">
        <div className="np-inner np-reveal">
          <p className="np-eyebrow">Under the hood</p>
          <h2 className="np-heading">Tech stack.</h2>
          <div className="np-tech-list">
            {TECH.map(({ name, desc }) => (
              <details key={name} className="np-tech">
                <summary>
                  <span className="np-tech-plus" aria-hidden="true" />
                  {name}
                </summary>
                <p>{desc}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── Roadmap ── */}
      <section className="np-section" id="roadmap">
        <div className="np-inner np-inner--center np-reveal">
          <p className="np-eyebrow">Roadmap</p>
          <h2 className="np-heading">Built in the open.</h2>
          <p className="np-body">
            {summary.released} released · {summary.inProgress} in progress
          </p>
          {summary.current.length > 0 ? (
            <div className="np-phases">
              {summary.current.map((item) => (
                <div key={item.id} className="np-phase">
                  <span className="np-phase-label">{item.title}</span>
                  <span className="np-badge np-badge--active">{statusLabel(item.status)}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="np-body">Nothing in progress right now.</p>
          )}
          <div className="np-roadmap-links">
            <Link to="/roadmap" className="np-pill np-pill--ghost">Full roadmap</Link>
            <Link to="/next" className="np-pill np-pill--ghost">Next build</Link>
          </div>
        </div>
      </section>

      <div className="np-bar">
        <p><b>noplan</b> — free on the App Store for iPhone.</p>
        <div className="np-bar-actions">
          <a href={APP_STORE_URL} className="np-pill np-pill--solid">Download</a>
          <Link to="/feedback" className="np-pill np-pill--ghost">Send feedback</Link>
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
