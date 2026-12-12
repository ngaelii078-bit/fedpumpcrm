import type { Metadata } from "next";
import Link from "next/link";
import styles from "./login.module.css";

export const metadata: Metadata = {
  title: "Sign in preview | LexBridge CRM",
  description: "Preview of the LexBridge CRM sign-in screen.",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <main className={styles.page}>
      <div className={styles.wrap}>
        <div className={styles.brand}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/lexbridge-logo.png" alt="LexBridge Group" width="190" height="75" />
          <span>CLIENT RELATIONSHIP MANAGEMENT</span>
        </div>

        <div className={styles.layout}>
          <div className={styles.intro}>
            <p className={styles.eyebrow}>ONE RELATIONSHIP. EVERY SOLUTION.</p>
            <h1>Everything your business needs, in one place<span>.</span></h1>
            <p>Keep your customers, opportunities and conversations together.</p>
            <div className={styles.introFoot}>LEXBRIDGE GROUP <span> / </span> CRM</div>
          </div>

          <section className={styles.card} aria-labelledby="login-heading">
            <p className={styles.preview}>SIGN-IN PREVIEW</p>
            <h2 id="login-heading">Welcome back</h2>
            <p className={styles.lead}>Sign in to your LexBridge workspace.</p>
            <div className={styles.notice} role="note">
              <strong>Setup needed</strong>
              <p>Sign-in and shared data storage are not connected yet. This screen does not protect or save company data.</p>
            </div>
            <form aria-describedby="login-status">
              <label htmlFor="email">Email address</label>
              <input id="email" name="email" type="email" placeholder="you@company.com" autoComplete="username" disabled />
              <label htmlFor="password">Password</label>
              <input id="password" name="password" type="password" placeholder="Enter your password" autoComplete="current-password" disabled />
              <button type="button" disabled aria-describedby="login-status">Sign in <span aria-hidden="true">→</span></button>
              <p id="login-status" className={styles.status}>Sign-in will be available after setup.</p>
            </form>
            <div className={styles.divider} />
            <Link className={styles.demo} href="/">Open the CRM demo <span aria-hidden="true">→</span></Link>
            <p className={styles.demoNote}>Demo uses sample data stored in this browser only.</p>
          </section>
        </div>
        <footer className={styles.footer}>LEXBRIDGE GROUP <span>•</span> CRM PREVIEW</footer>
      </div>
    </main>
  );
}
