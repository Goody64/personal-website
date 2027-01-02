// ========================================
// Life ERP - Data Service
// Abstracts storage: localStorage (local) or Supabase (cloud sync)
// ========================================

const DATA_DOMAINS = ['tasks', 'goals', 'habits', 'chores', 'finance', 'journal', 'lifeLog'];
const STORAGE_PREFIX = 'lifeErp_';
const DATA_KEYS = {
  tasks: STORAGE_PREFIX + 'tasks',
  goals: STORAGE_PREFIX + 'goals',
  habits: STORAGE_PREFIX + 'habits',
  chores: STORAGE_PREFIX + 'chores',
  finance: STORAGE_PREFIX + 'finance',
  journal: STORAGE_PREFIX + 'journal',
  lifeLog: STORAGE_PREFIX + 'lifeLog'
};

const UNSAVED_PREFIX = STORAGE_PREFIX + 'unsaved__';

function getDefault(domain) {
  if (domain === 'finance') return { transactions: [], accounts: [] };
  return [];
}

function countDomainRecords(domain, data) {
  if (data == null) return 0;
  if (domain === 'finance') {
    if (typeof data !== 'object') return 0;
    return (data.transactions?.length || 0) + (data.accounts?.length || 0);
  }
  return Array.isArray(data) ? data.length : 0;
}

function domainHasContent(domain, data) {
  return countDomainRecords(domain, data) > 0;
}

function mergeArraysById(a, b) {
  const map = new Map();
  const add = (item) => {
    if (!item || typeof item !== 'object') return;
    const id = item.id;
    if (!id) {
      const key = '_noid_' + JSON.stringify(item).slice(0, 240);
      if (!map.has(key)) map.set(key, item);
      return;
    }
    const existing = map.get(id);
    if (!existing) {
      map.set(id, item);
      return;
    }
    const tsA = item.updatedAt || item.createdAt || 0;
    const tsB = existing.updatedAt || existing.createdAt || 0;
    map.set(id, tsA >= tsB ? { ...existing, ...item } : { ...item, ...existing });
  };
  (b || []).forEach(add);
  (a || []).forEach(add);
  return Array.from(map.values());
}

function mergeFinance(local, cloud) {
  const l = local && typeof local === 'object' ? local : { transactions: [], accounts: [] };
  const c = cloud && typeof cloud === 'object' ? cloud : { transactions: [], accounts: [] };
  return {
    ...c,
    ...l,
    transactions: mergeArraysById(l.transactions, c.transactions),
    accounts: mergeArraysById(l.accounts, c.accounts),
    recurring: mergeArraysById(l.recurring, c.recurring),
    budgets: { ...(c.budgets || {}), ...(l.budgets || {}) },
    settings: { ...(c.settings || {}), ...(l.settings || {}) },
    accountSlotOrder: l.accountSlotOrder || c.accountSlotOrder
  };
}

function mergeDomain(domain, local, cloud) {
  const hasLocal = domainHasContent(domain, local);
  const hasCloud = domainHasContent(domain, cloud);
  if (!hasLocal) return cloud ?? getDefault(domain);
  if (!hasCloud) return local;
  if (domain === 'finance') return mergeFinance(local, cloud);
  if (Array.isArray(local) || Array.isArray(cloud)) {
    return mergeArraysById(Array.isArray(local) ? local : [], Array.isArray(cloud) ? cloud : []);
  }
  return countDomainRecords(domain, local) >= countDomainRecords(domain, cloud) ? local : cloud;
}

function mergeAllPayloads(localPayload, cloudPayload) {
  const result = {};
  DATA_DOMAINS.forEach(domain => {
    result[domain] = mergeDomain(domain, localPayload?.[domain], cloudPayload?.[domain]);
  });
  return result;
}

// Local storage helpers
function getLocal(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw != null ? JSON.parse(raw) : null;
  } catch { return null; }
}
function setLocal(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
    return true;
  } catch { return false; }
}

// ========================================
// Data Service API
// ========================================
const dataService = {
  _supabase: null,
  _useCloud: false,
  _userId: null,
  // Domains this page must merge with the cloud before saving, because it never
  // loaded them or another device changed them. Saving outright would erase records.
  _mergeBeforeSave: new Set(),
  _seenAt: {},
  _saveQueue: {},
  _loadFailed: new Set(),
  _notInCloud: {}, // what the last failed or running save tried to store, in case the browser's storage is full

  // Domains with changes that never reached the cloud. Stored, so a refresh remembers them.
  _unsaved() {
    return [...new Set([...(getLocal(UNSAVED_PREFIX + this._userId) || []), ...Object.keys(this._notInCloud)])];
  },
  _markUnsaved(domain, unsaved) {
    const rest = this._unsaved().filter((d) => d !== domain);
    setLocal(UNSAVED_PREFIX + this._userId, unsaved ? [...rest, domain] : rest);
  },

  /** Whether signing out would delete entries logged while signed out, or another account's unsaved changes. */
  _hasOtherData() {
    return this._hasOtherUnsaved() || DATA_DOMAINS.some((domain) => {
      const account = this._userId ? getLocal(this._key(domain)) : null;
      const both = mergeDomain(domain, getLocal(DATA_KEYS[domain]), account);
      return countDomainRecords(domain, both) > countDomainRecords(domain, account);
    });
  },

  /** Whether an account that is not signed in, such as one whose session expired, has unsaved changes here. */
  _hasOtherUnsaved() {
    const own = UNSAVED_PREFIX + this._userId;
    return Object.keys(localStorage).some(
      (key) => key.startsWith(UNSAVED_PREFIX) && key !== own && getLocal(key)?.length,
    );
  },

  /** Waits for saves in progress and retries failed ones. Resolves to false if signing out would lose anything. */
  async saveUnsaved() {
    if (!this._useCloud || !this._supabase) return !this._hasOtherData();
    await Promise.all(Object.values(this._saveQueue));
    for (const domain of this._unsaved()) {
      const pending = this._notInCloud[domain];
      const stored = getLocal(this._key(domain));
      // With no copy left there is nothing to save, and saving would empty the cloud copy.
      if (pending == null && stored == null) this._markUnsaved(domain, false);
      else {
        // The stored copy may hold another tab's changes, which this page is not showing.
        if (JSON.stringify(pending) !== JSON.stringify(stored)) this._mergeBeforeSave.add(domain);
        await this.save(domain, mergeDomain(domain, pending, stored));
      }
    }
    return (await Promise.all(Object.values(this._saveQueue))).every(Boolean) && !this._hasOtherData();
  },

  /** Why the cloud cannot be reached, or '' if it can. Loads no data, so later saves are unaffected. */
  async connectionError() {
    const { error } = await this._supabase.from('user_data').select('domain').limit(1);
    return error ? error.message || 'unknown error' : '';
  },

  /** The page is showing an older copy, so until it catches up every save must merge with the cloud. */
  startedFromOldCopy() {
    DATA_DOMAINS.forEach((domain) => this._mergeBeforeSave.add(domain));
  },
  /** Loads a domain once its running saves are done. */
  async latest(domain) {
    await this._saveQueue[domain];
    return this.get(domain);
  },
  /** The page now shows what `latest` returned, so its saves can replace the cloud copy. */
  showingLatest(domain) {
    if (!this._loadFailed.has(domain)) this._mergeBeforeSave.delete(domain);
  },

  // Local cache key. When signed in, namespace by user id so different accounts
  // (or anonymous use) never share a cache — prevents data bleeding across accounts.
  _key(domain) {
    const base = DATA_KEYS[domain] || STORAGE_PREFIX + domain;
    return this._userId ? base + '__' + this._userId : base;
  },

  init() {
    try {
      const config = typeof SUPABASE_CONFIG !== 'undefined' ? SUPABASE_CONFIG : null;
      if (!config?.url || !config?.anonKey || config.url.includes('YOUR_') || config.anonKey.includes('YOUR_')) {
        this._useCloud = false;
        return Promise.resolve();
      }
      if (typeof supabase === 'undefined') {
        console.warn('Supabase not loaded. Using localStorage.');
        return Promise.resolve();
      }
      this._supabase = supabase.createClient(config.url, config.anonKey);
      return this._checkSession();
    } catch (err) {
      console.warn('Supabase init failed:', err);
      this._useCloud = false;
      return Promise.resolve();
    }
  },

  async _checkSession() {
    if (!this._supabase) return;
    const { data: { session } } = await this._supabase.auth.getSession();
    this._useCloud = !!session;
    this._userId = session?.user?.id || null;
    return session;
  },

  isCloudEnabled() {
    return !!this._supabase;
  },

  isSignedIn() {
    return this._useCloud;
  },

  async getSession() {
    if (!this._supabase) return null;
    const { data: { session } } = await this._supabase.auth.getSession();
    return session;
  },

  async signIn(email, password) {
    if (!this._supabase) return { error: new Error('Supabase not configured') };
    const { data, error } = await this._supabase.auth.signInWithPassword({ email, password });
    if (!error) { this._useCloud = true; this._userId = data?.user?.id || null; }
    return { data, error };
  },

  async signUp(email, password, displayName) {
    if (!this._supabase) return { error: new Error('Supabase not configured') };
    const redirectTo = typeof window !== 'undefined' ? (window.location.href.replace(/[^/]*$/, '') + 'dashboard.html') : undefined;
    const { data, error } = await this._supabase.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName || email.split('@')[0] },
        emailRedirectTo: redirectTo
      }
    });
    if (!error) { this._useCloud = true; this._userId = data?.user?.id || null; }
    return { data, error };
  },

  async updateDisplayName(name) {
    if (!this._supabase) return { error: new Error('Supabase not configured') };
    const { data, error } = await this._supabase.auth.updateUser({ data: { display_name: name } });
    return { data, error };
  },

  async resetPasswordForEmail(email) {
    if (!this._supabase) return { error: new Error('Supabase not configured') };
    const redirectTo = typeof window !== 'undefined' ? (window.location.href.replace(/[^/]*$/, '') + 'dashboard.html') : undefined;
    const { data, error } = await this._supabase.auth.resetPasswordForEmail(email, { redirectTo });
    return { data, error };
  },

  async signOut() {
    if (this._supabase) await this._supabase.auth.signOut();
    this._useCloud = false;
    this.clearLocalCache();
    this._userId = null;
  },
  clearLocalCache() {
    // Clear base keys AND every per-user namespaced key (lifeErp_<domain>__<uid>).
    const prefixes = [...DATA_DOMAINS.map(d => DATA_KEYS[d] || STORAGE_PREFIX + d), STORAGE_PREFIX + 'unsaved'];
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (prefixes.some(p => k === p || k.startsWith(p + '__'))) localStorage.removeItem(k);
      }
    } catch {
      prefixes.forEach(p => { try { localStorage.removeItem(p); } catch {} });
    }
  },

  countDomainRecords(domain, data) {
    return countDomainRecords(domain, data);
  },

  domainHasContent(domain, data) {
    return domainHasContent(domain, data);
  },

  mergeDomain(domain, local, cloud) {
    return mergeDomain(domain, local, cloud);
  },

  mergeAllPayloads(localPayload, cloudPayload) {
    return mergeAllPayloads(localPayload, cloudPayload);
  },

  /** The cloud copy of a domain, or null if there is none. Throws if it cannot be read. */
  async getCloudOnly(domain) {
    if (!this._useCloud || !this._supabase) return null;
    const { data: { user }, error: userError } = await this._supabase.auth.getUser();
    if (userError || !user) throw userError || new Error('Not signed in');
    this._userId = user.id;
    const { data, error } = await this._supabase
      .from('user_data')
      .select('data, updated_at')
      .eq('user_id', user.id)
      .eq('domain', domain)
      .maybeSingle();
    if (error) throw error;
    this._seenAt[domain] = data ? Date.parse(data.updated_at) : null;
    return data?.data ?? null;
  },

  async get(domain) {
    if (!this._useCloud || !this._supabase) {
      return getLocal(this._key(domain)) ?? getDefault(domain);
    }
    let cloud;
    try {
      cloud = await this.getCloudOnly(domain);
      this._loadFailed.delete(domain);
    } catch (err) {
      console.warn('DataService get error:', err);
      this._loadFailed.add(domain);
      this._mergeBeforeSave.add(domain);
      this._report('load-failed', domain);
      return getLocal(this._key(domain)) ?? getDefault(domain);
    }
    const local = getLocal(this._key(domain)); // this user's own cached copy
    const result = cloud != null && domainHasContent(domain, local)
      ? mergeDomain(domain, local, cloud)
      : cloud ?? local ?? getDefault(domain);
    setLocal(this._key(domain), result);
    return result;
  },

  /** Saves on this device, then to the cloud. Resolves to false if the cloud save failed. */
  save(domain, data) {
    const snapshot = JSON.parse(JSON.stringify(data));
    setLocal(this._key(domain), snapshot); // cache locally (namespaced per user when signed in)
    if (!this._useCloud || !this._supabase) return Promise.resolve(true);
    this._markUnsaved(domain, true);
    this._notInCloud[domain] = snapshot;
    // One at a time per domain, so an older save can never land after a newer one.
    const run = (this._saveQueue[domain] || Promise.resolve()).then(() => this._saveToCloud(domain, snapshot));
    this._saveQueue[domain] = run;
    run.then((ok) => {
      if (!ok || this._saveQueue[domain] !== run) return;
      delete this._notInCloud[domain];
      this._markUnsaved(domain, false);
    });
    return run;
  },

  async _saveToCloud(domain, data) {
    try {
      const { data: { user }, error: userError } = await this._supabase.auth.getUser();
      if (userError || !user) throw userError || new Error('Not signed in');
      if (!this._mergeBeforeSave.has(domain)) {
        const { data: row, error } = await this._supabase
          .from('user_data')
          .select('updated_at')
          .eq('user_id', user.id)
          .eq('domain', domain)
          .maybeSingle();
        if (error) throw error;
        const cloudAt = row ? Date.parse(row.updated_at) : null;
        if (cloudAt !== (this._seenAt[domain] ?? null)) {
          this._mergeBeforeSave.add(domain);
          this._report('changed-elsewhere', domain);
        }
      }
      let toSave = data;
      if (this._mergeBeforeSave.has(domain)) {
        const cloud = await this.getCloudOnly(domain);
        if (cloud != null) toSave = mergeDomain(domain, data, cloud);
        setLocal(this._key(domain), toSave);
      }
      const { data: saved, error } = await this._supabase
        .from('user_data')
        .upsert({
          user_id: user.id,
          domain,
          data: toSave,
          updated_at: new Date().toISOString()
        }, { onConflict: 'user_id,domain' })
        .select('updated_at')
        .single();
      if (error) throw error;
      this._seenAt[domain] = Date.parse(saved.updated_at);
      return true;
    } catch (err) {
      console.warn('DataService save error:', err);
      this._report('save-failed', domain);
      return false;
    }
  },

  _report(status, domain) {
    window.dispatchEvent(new CustomEvent('lifeerp:sync', { detail: { status, domain } }));
  },

  async loadAll() {
    const result = {};
    for (const domain of DATA_DOMAINS) {
      result[domain] = await this.get(domain);
    }
    return result;
  },

  /** Merge this browser's localStorage with cloud — union by id, never wipe the larger dataset. */
  async mergeLocalWithCloud() {
    if (!this._supabase) return { error: new Error('Supabase not configured') };
    const { data: { user } } = await this._supabase.auth.getUser();
    if (!user) return { error: new Error('Not signed in') };
    this._useCloud = true;
    this._userId = user.id;
    const summary = {};
    for (const domain of DATA_DOMAINS) {
      const key = this._key(domain);
      const local = getLocal(key);
      const cloud = await this.getCloudOnly(domain);
      const merged = mergeDomain(domain, local, cloud);
      summary[domain] = {
        local: countDomainRecords(domain, local),
        cloud: countDomainRecords(domain, cloud),
        merged: countDomainRecords(domain, merged)
      };
      await this.save(domain, merged);
    }
    return { summary };
  },

  async importLocalToCloud() {
    return this.mergeLocalWithCloud();
  }
};

// Expose for admin.js
window.dataService = dataService;
window.DATA_DOMAINS = DATA_DOMAINS;
