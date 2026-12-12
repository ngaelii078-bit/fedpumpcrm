"use client";

import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createRecordClient, CrmRequestError, type CrmRecord } from "../record-client";

type Customer = { company: string; contact: string; phone: string; email: string };
type Deal = { title: string; customerId: string; service: string; status: string };
type Membership = { organization_id: string; role: string };
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export function App() {
  const supabase = useMemo(() => url && key ? createClient(url, key) : null, []);
  if (!supabase || !url || !key) return <main className="login"><div className="panel"><p className="eyebrow">LexBridge CRM</p><h1>Setup required</h1><p>Connect the company Supabase project before signing in. This capture foundation is not the complete CRM and has not yet been validated for live data.</p></div></main>;
  return <Session supabase={supabase} projectUrl={url} publicKey={key} />;
}

function Session({ supabase, projectUrl, publicKey }: { supabase: SupabaseClient; projectUrl: string; publicKey: string }) {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [requestReset, setRequestReset] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmation, setConfirmation] = useState("");
  useEffect(() => {
    let active = true;
    // Invite and reset links must target the configured, allow-listed /?auth=setup URL.
    if (new URLSearchParams(window.location.search).get("auth") === "setup") setRecovery(true);
    const syncUser = async () => {
      try {
        const { data } = await supabase.auth.getUser();
        if (active) setUser(data.user);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setChecking(false);
      }
    };
    void syncUser();
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      if (!session) { setUser(null); setChecking(false); }
      else { setTimeout(() => void syncUser(), 0); }
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [supabase]);
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const { error: loginError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (loginError) setError("Sign-in failed. Check your details or contact your administrator.");
    } catch { setError("Could not connect. Please try again."); }
    finally { setPassword(""); setBusy(false); }
  }
  async function sendReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const redirectTo = new URL("/?auth=setup", window.location.origin).toString();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
      if (resetError) throw resetError;
      setMessage("If this address has an account, you will receive a password reset link.");
    } catch { setError("Could not send the reset request. Please try again later."); }
    finally { setBusy(false); }
  }
  async function setNewPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    if (password.length < 12) { setError("Use at least 12 characters for your password."); return; }
    if (password !== confirmation) { setError("Passwords do not match."); return; }
    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword(""); setConfirmation("");
      setRecovery(false);
      window.history.replaceState(null, "", window.location.pathname);
      setMessage("Password updated. Your account is ready.");
    } catch { setError("Could not update the password. Your link may have expired; request a new one."); }
    finally { setBusy(false); }
  }
  if (checking) return <main className="login"><p>Checking your session…</p></main>;
  if (recovery) return <main className="login"><div className="panel"><p className="eyebrow">LexBridge Group</p><h1>Set your password</h1>{user ? <form onSubmit={setNewPassword}><p>Choose a password for your approved staff account.</p><label>New password<input type="password" required minLength={12} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label><label>Confirm password<input type="password" required minLength={12} autoComplete="new-password" value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label>{error && <p className="error" role="alert">{error}</p>}<button disabled={busy}>{busy ? "Saving…" : "Save password"}</button></form> : <><p>This link is invalid or has expired. Request a new password reset link or ask your administrator for a new invitation.</p><button onClick={() => { setRecovery(false); setRequestReset(true); window.history.replaceState(null, "", window.location.pathname); }}>Request a new link</button></>}</div></main>;
  if (!user) return <main className="login"><div className="panel"><p className="eyebrow">LexBridge Group</p><h1>{requestReset ? "Reset your password" : "CRM sign in"}</h1><p>{requestReset ? "Enter your email address to request a reset link." : "For approved team members. Ask your administrator for access."}</p><form onSubmit={requestReset ? sendReset : login}><label>Email<input type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></label>{!requestReset && <label>Password<input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>}{error && <p className="error" role="alert">{error}</p>}{message && <p className="notice" role="status">{message}</p>}<button disabled={busy}>{busy ? "Please wait…" : requestReset ? "Send reset link" : "Sign in"}</button></form><button type="button" className="secondary" onClick={() => { setRequestReset(!requestReset); setError(""); setMessage(""); setPassword(""); }}>{requestReset ? "Back to sign in" : "Forgot your password?"}</button></div></main>;
  return <Capture key={user.id} supabase={supabase} projectUrl={projectUrl} publicKey={publicKey} user={user} />;
}

function Capture({ supabase, projectUrl, publicKey, user }: { supabase: SupabaseClient; projectUrl: string; publicKey: string; user: User }) {
  const [memberships, setMemberships] = useState<Membership[] | null>(null);
  const [org, setOrg] = useState("");
  const [customers, setCustomers] = useState<CrmRecord<Customer>[]>([]);
  const [deals, setDeals] = useState<CrmRecord<Deal>[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const requestNumber = useRef(0);
  const [company, setCompany] = useState(""); const [contact, setContact] = useState(""); const [phone, setPhone] = useState(""); const [customerEmail, setCustomerEmail] = useState("");
  const [title, setTitle] = useState(""); const [customerId, setCustomerId] = useState(""); const [service, setService] = useState("National courier");
  const records = useMemo(() => createRecordClient({ url: projectUrl, publishableKey: publicKey, accessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null }), [projectUrl, publicKey, supabase]);
  useEffect(() => { let active = true; void supabase.from("crm_memberships").select("organization_id,role").eq("user_id", user.id).then(({ data, error: e }) => { if (!active) return; if (e) setError("Could not load company access. Try signing in again."); else { const m = (data ?? []) as Membership[]; setMemberships(m); if (m.length === 1) setOrg(m[0].organization_id); } }); return () => { active = false; }; }, [supabase, user.id]);
  const load = useCallback(async (selectedOrg: string) => { const current = ++requestNumber.current; setError(""); try { const [cs, ds] = await Promise.all([records.listPage<Customer>(selectedOrg, "customers", 0, 100), records.listPage<Deal>(selectedOrg, "deals", 0, 100)]); if (current === requestNumber.current) { setCustomers(cs); setDeals(ds); } } catch { if (current === requestNumber.current) setError("Could not load records. Check your connection and access, then refresh."); } }, [records]);
  useEffect(() => { setCustomers([]); setDeals([]); setCustomerId(""); if (org) void load(org); return () => { requestNumber.current++; }; }, [org, load]);
  async function createCustomer(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!org || busy) return; setBusy(true); setError(""); setNotice(""); try { await records.save(org, "customers", crypto.randomUUID(), { company: company.trim(), contact: contact.trim(), phone: phone.trim(), email: customerEmail.trim() }, null); setCompany(""); setContact(""); setPhone(""); setCustomerEmail(""); setNotice("Customer saved."); await load(org); } catch (e) { setError(e instanceof CrmRequestError && e.conflict ? "This record already exists. Refresh and check before trying again." : "Save could not be confirmed. Refresh and check before trying again to avoid duplicates."); } finally { setBusy(false); } }
  async function createDeal(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!org || busy) return; setBusy(true); setError(""); setNotice(""); try { await records.save(org, "deals", crypto.randomUUID(), { title: title.trim(), customerId, service, status: "enquiry" }, null); setTitle(""); setNotice("Enquiry saved."); await load(org); } catch { setError("Save could not be confirmed. Refresh and check before trying again to avoid duplicates."); } finally { setBusy(false); } }
  return <><header><strong>LEXBRIDGE <span>GROUP</span></strong><div><span>{user.email}</span><button className="secondary" onClick={() => void supabase.auth.signOut()}>Sign out</button></div></header><main className="workspace"><p className="eyebrow">Customer capture foundation</p><h1>Company records</h1><p className="intro">This is a limited, unverified foundation for customer and enquiry capture. The existing CRM workflows and website enquiry integration are not included yet. Do not use for live data until deployment checks are complete.</p>{memberships === null ? <p>Checking company access…</p> : memberships.length === 0 ? <p className="error">No company access is assigned. Contact your administrator.</p> : <><label className="organization">Company access<select value={org} onChange={e => setOrg(e.target.value)}><option value="">Select a company</option>{memberships.map(m => <option key={m.organization_id} value={m.organization_id}>{m.organization_id}</option>)}</select></label>{org && <>{error && <p className="error" role="alert">{error}</p>}{notice && <p className="notice" role="status">{notice}</p>}<div className="columns"><section className="card"><h2>Add a customer</h2><form onSubmit={createCustomer}><label>Company<input required maxLength={200} value={company} onChange={e => setCompany(e.target.value)} /></label><label>Contact name<input required maxLength={200} value={contact} onChange={e => setContact(e.target.value)} /></label><label>Telephone<input type="tel" required maxLength={50} value={phone} onChange={e => setPhone(e.target.value)} /></label><label>Email<input type="email" maxLength={254} value={customerEmail} onChange={e => setCustomerEmail(e.target.value)} /></label><button disabled={busy}>Save customer</button></form></section><section className="card"><h2>Add an enquiry</h2><form onSubmit={createDeal}><label>Customer<select required value={customerId} onChange={e => setCustomerId(e.target.value)}><option value="">Select a customer</option>{customers.map(c => <option key={c.record_id} value={c.record_id}>{c.data.company}</option>)}</select></label><label>Enquiry<input required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /></label><label>Service<select value={service} onChange={e => setService(e.target.value)}>{["National courier", "International courier", "Freight", "Customs clearing", "Dedicated transport", "SVA"].map(s => <option key={s}>{s}</option>)}</select></label><button disabled={busy || !customerId}>Save enquiry</button></form></section></div><div className="columns"><section className="card"><h2>Customers</h2>{customers.length ? <ul>{customers.map(c => <li key={c.record_id}><strong>{c.data.company}</strong><span>{c.data.contact} · {c.data.phone}</span></li>)}</ul> : <p>No customers shown yet.</p>}{customers.length === 100 && <p>Showing the first 100 customers. Paging is not yet available.</p>}</section><section className="card"><h2>Enquiries</h2>{deals.length ? <ul>{deals.map(d => <li key={d.record_id}><strong>{d.data.title}</strong><span>{d.data.service} · {d.data.status}</span></li>)}</ul> : <p>No enquiries shown yet.</p>}{deals.length === 100 && <p>Showing the first 100 enquiries. Paging is not yet available.</p>}</section></div></>}</>}</main></>;
}
