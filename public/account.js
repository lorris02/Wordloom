import { starterWords } from './starter.js';
import { validWord, safeWord, normalizeWord } from './learning.js';

const $ = s => document.querySelector(s);
const escape = value =>
  String(value ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const cacheKey = id => 'wordloom-account-v1:' + id;
export async function api(path, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch('/api/' + path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw Error('Account service is unavailable. Please try again.');
  }
  if (!response.ok) {
    const error = Error(result.error || 'Please try again.');
    error.status = response.status;
    error.code = result.code;
    throw error;
  }
  return result;
}

// Revision checks prevent a stale tab/device from silently overwriting newer work.
export class CloudCollection {
  constructor({ request = api, storage = localStorage, onStatus = () => {}, onConflict = () => {} } = {}) {
    this.request = request;
    this.storage = storage;
    this.onStatus = onStatus;
    this.onConflict = onConflict;
    this.user = null;
    this.generation = 0;
    this.inflight = null;
    this.timer = null;
    this.conflict = null;
  }
  cache() {
    try {
      this.storage.setItem(
        cacheKey(this.user.id),
        JSON.stringify({ data: this.data, revision: this.revision, dirty: this.dirty }),
      );
    } catch {
      this.onStatus('Cloud saving active; device backup unavailable.');
    }
  }
  async load(user) {
    this.stop();
    this.user = user;
    const remote = await this.request('collection');
    let cached;
    try {
      cached = JSON.parse(this.storage.getItem(cacheKey(user.id)));
    } catch {}
    this.revision = remote.revision;
    this.dirty = false;
    if (
      cached?.dirty &&
      Number.isSafeInteger(cached.revision) &&
      Array.isArray(cached.data?.words) &&
      cached.data.words.every(validWord) &&
      Array.isArray(cached.data?.history) &&
      cached.data.history.every(h => h && Number.isFinite(h.at) && typeof h.word === 'string')
    ) {
      this.data = cached.data;
      this.dirty = true;
      if (cached.revision !== remote.revision) {
        this.conflict = remote;
        this.onStatus('Choose a version to finish saving.');
        this.onConflict();
      }
    } else this.data = remote.data;
    this.cache();
    if (!this.conflict) this.onStatus(this.dirty ? 'Changes waiting to save.' : 'Saved to your account.');
    return structuredClone(this.data);
  }
  save(data) {
    if (!this.user) return;
    this.data = structuredClone(data);
    this.dirty = true;
    this.generation++;
    this.cache();
    if (this.conflict) {
      this.onStatus('Choose a version to finish saving.');
      return;
    }
    this.onStatus('Saving your words…');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.flush();
    }, 800);
  }
  async flush() {
    clearTimeout(this.timer);
    if (this.inflight) {
      await this.inflight;
      if (this.dirty && !this.conflict) return this.flush();
      return;
    }
    if (!this.user || !this.dirty || this.conflict) return;
    const user = this.user,
      generation = this.generation;
    this.inflight = (async () => {
      try {
        const result = await this.request('collection', { data: this.data, revision: this.revision }, 'PUT');
        if (this.user !== user) return;
        this.revision = result.revision;
        if (generation === this.generation) this.dirty = false;
        this.cache();
        this.onStatus(this.dirty ? 'Saving your latest changes…' : 'Saved to your account.');
      } catch (error) {
        if (this.user !== user) return;
        if (error.status === 409) {
          try {
            this.conflict = await this.request('collection');
            this.onConflict();
          } catch {
            this.conflict = { unavailable: true };
          }
          this.onStatus('Collection changed elsewhere. Choose a version in Account.');
        } else if (error.status === 401)
          this.onStatus('Session expired. Sign in again to save these changes.');
        else {
          this.onStatus(
            error.status === 400 || error.status === 413
              ? 'Cloud limit reached. Export a backup or reduce your collection.'
              : 'Not saved to the cloud yet. Kept on this device; retrying.',
          );
          if (![400, 413].includes(error.status))
            this.timer = setTimeout(() => {
              void this.flush();
            }, 30000);
        }
      } finally {
        this.inflight = null;
      }
    })();
    await this.inflight;
    // A newer edit made while the request was running must get its own write.
    if (this.user === user && this.dirty && !this.conflict && generation !== this.generation)
      return this.flush();
  }
  async resolve(useLocal) {
    if (!this.conflict) return this.data;
    const remote = await this.request('collection');
    this.revision = remote.revision;
    this.conflict = null;
    if (useLocal) {
      this.cache();
      await this.flush();
    } else {
      this.data = remote.data;
      this.dirty = false;
      this.cache();
      this.onStatus('Saved to your account.');
    }
    return structuredClone(this.data);
  }
  stop() {
    clearTimeout(this.timer);
    this.user = null;
    this.conflict = null;
    this.dirty = false;
    this.generation++;
  }
}

export function setupAccounts({ getData, loadData, loadGuest, toast, openProfile, leaveProfile }) {
  let user = null,
    mode = 'login',
    resetAvailable = false,
    resetToken = new URLSearchParams(location.search).get('passwordReset') || '',
    confirmToken = new URLSearchParams(location.search).get('confirmEmail') || '',
    pendingEmail = '',
    busy = false;
  const dialog = $('#account-dialog');
  const cloud = new CloudCollection({
    onStatus: message => {
      $('#sync-status').textContent = message;
      $('#storage-note').textContent = message;
    },
    onConflict: () => toast('Your words changed elsewhere. Open Account to choose which version to keep.'),
  });
  function refresh() {
    $('#account-open').textContent = user ? user.name : 'Sign in';
    $('#account-open').setAttribute('aria-label', user ? 'Open account' : 'Sign in');
    $('#sync-status').hidden = !user;
    $('#storage-note').textContent = user
      ? $('#sync-status').textContent
      : 'Saved in this browser. No account needed.';
  }
  function open(next = 'login') {
    mode = next;
    draw();
    if (!dialog.open) dialog.showModal();
  }
  function draw() {
    let content;
    if (user)
      content = `<h2>Hi, ${escape(user.name)}.</h2><p>Signed in as <strong>${escape(user.email || user.username)}</strong></p><div class="account-sync">${escape($('#sync-status').textContent)}</div>${user.emailConfirmed === false ? `<div class="notice"><p>Confirm <strong>${escape(user.email)}</strong> with the link we sent. Until then, signing in again on other devices won’t work.</p><button class="button secondary" id="resend-confirm">Send the link again</button></div>` : ''}${cloud.conflict ? '<div class="notice"><p>Another device saved a different version. Export a backup before replacing either version.</p><button class="button secondary" id="use-cloud">Use cloud version</button> <button class="button secondary" id="use-local">Keep this device’s version</button></div>' : ''}<div class="account-actions"><button class="button secondary" id="sync-now">Save now</button><button class="button secondary" id="logout">Sign out</button></div><details><summary>Change email</summary><form id="contact-form"><label for="contact-email">Email</label><input id="contact-email" type="email" autocomplete="email" required value="${escape(user.email || '')}"><button class="button secondary">Save email</button></form></details>`;
    else if (mode === 'check-email')
      content = `<h2>Check your email.</h2><p>We sent a link to <strong>${escape(pendingEmail)}</strong>. Open it on this device to finish your account. Your words stay here while you wait.</p><button class="button secondary wide" id="resend-confirm">Send the link again</button><p class="account-switch">Confirmed on another device? <button type="button" class="text-button" data-account-mode="login">Sign in</button></p>`;
    else if (mode === 'set-password')
      content = `<h2>Choose a new password.</h2><form id="account-form"><label for="account-password">New password</label><input id="account-password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required><p class="hint">At least 8 characters.</p><button class="button primary wide" type="submit">Update password</button></form>`;
    else if (mode === 'reset-request')
      content = `<h2>Reset your password.</h2><p>Enter your email and we’ll send you a reset link.</p><form id="account-form"><label for="account-reset-email">Email</label><input id="account-reset-email" type="email" autocomplete="email" required><button class="button primary wide" type="submit">Send reset link</button></form><button class="text-button" id="back-to-login">Back to sign in</button>`;
    else {
      const creating = mode === 'create';
      content = `<h2>${creating ? 'Create your account.' : 'Welcome back.'}</h2><p>${creating ? 'Keep your words on every device.' : 'Sign in to pick up where you left off.'}</p><form id="account-form">${creating ? '<label for="account-name">Name</label><input id="account-name" autocomplete="name" maxlength="50" required>' : ''}<label for="account-email">Email</label><input id="account-email" ${creating ? 'type="email" autocomplete="email"' : 'autocomplete="username"'} maxlength="254" required><label for="account-password">Password</label><input id="account-password" type="password" autocomplete="${creating ? 'new-password' : 'current-password'}" ${creating ? 'minlength="8"' : ''} maxlength="128" required>${creating ? '<p class="hint">At least 8 characters.</p>' : ''}<button class="button primary wide" type="submit">${creating ? 'Create account' : 'Sign in'}</button></form>${!creating && resetAvailable ? '<button class="text-button" id="forgot-password">Forgot password?</button>' : ''}<p class="account-switch">${creating ? 'Already have an account?' : 'New here?'} <button type="button" class="text-button" data-account-mode="${creating ? 'login' : 'create'}">${creating ? 'Sign in' : 'Create an account'}</button></p>`;
    }
    dialog.innerHTML = `<div class="dialog-heading"><span class="account-wordmark">wordloom</span><button class="icon-button" id="close-account" aria-label="Close account">×</button></div>${content}<p id="account-error" role="alert"></p>`;
    if (user) {
      const actions = dialog.querySelector('.account-actions');
      const guestButton = document.createElement('button');
      guestButton.className = 'button secondary';
      guestButton.textContent = 'Import guest words';
      guestButton.onclick = () =>
        run(async () => {
          await importGuestWords();
          draw();
        });
      actions.append(guestButton);
    }
    $('#close-account').onclick = () => dialog.close();
    dialog.querySelectorAll('[data-account-mode]').forEach(
      button =>
        (button.onclick = () => {
          mode = button.dataset.accountMode;
          draw();
        }),
    );
    if ($('#forgot-password'))
      $('#forgot-password').onclick = () => {
        mode = 'reset-request';
        draw();
      };
    if ($('#back-to-login'))
      $('#back-to-login').onclick = () => {
        mode = 'login';
        draw();
      };
    if ($('#account-form')) $('#account-form').onsubmit = authenticate;
    if ($('#resend-confirm'))
      $('#resend-confirm').onclick = () =>
        run(async () => {
          const result = await api('account/confirm/resend', { email: user?.email || pendingEmail });
          $('#account-error').className = 'ok';
          $('#account-error').textContent = result.message;
        });
    if ($('#contact-form'))
      $('#contact-form').onsubmit = event => {
        event.preventDefault();
        run(async () => {
          const result = await api('account/contact', {
            email: $('#contact-email').value,
          });
          user = result.user;
          draw();
          toast(user.emailConfirmed ? 'Email updated.' : 'Email updated. Check your inbox to confirm it.');
        });
      };
    if ($('#sync-now'))
      $('#sync-now').onclick = () =>
        run(async () => {
          await cloud.flush();
          draw();
        });
    if ($('#use-cloud'))
      $('#use-cloud').onclick = () =>
        run(async () => {
          loadData(await cloud.resolve(false));
          draw();
        });
    if ($('#use-local'))
      $('#use-local').onclick = () =>
        run(async () => {
          loadData(await cloud.resolve(true));
          draw();
        });
    if ($('#logout'))
      $('#logout').onclick = () =>
        run(async () => {
          await signOut();
          dialog.close();
        });
    if (busy) dialog.querySelectorAll('button,input').forEach(el => (el.disabled = true));
  }
  async function importGuestWords() {
    let guest;
    try {
      guest = JSON.parse(localStorage.getItem('wordloom-v1'));
    } catch {}
    if (!Array.isArray(guest?.words)) throw Error('There are no saved guest words on this device.');
    const current = structuredClone(getData()),
      known = new Set(current.words.map(w => normalizeWord(w.word)));
    let count = 0;
    for (const raw of guest.words.filter(validWord)) {
      const w = safeWord(raw);
      if (!known.has(normalizeWord(w.word))) {
        w.id = crypto.randomUUID();
        current.words.push(w);
        known.add(normalizeWord(w.word));
        count++;
      }
    }
    if (current.words.length > 5000)
      throw Error('Keep your account collection under 5,000 words. Export a guest backup instead.');
    const reviews = new Set(current.history.map(h => JSON.stringify([h.at, h.word, h.rating, h.mode])));
    for (const h of Array.isArray(guest.history) ? guest.history : []) {
      if (
        h &&
        Number.isFinite(h.at) &&
        typeof h.word === 'string' &&
        h.word.length <= 80 &&
        ['again', 'hard', 'good', 'easy'].includes(h.rating) &&
        ['flash', 'quiz', 'sentence', 'cloze'].includes(h.mode)
      ) {
        const key = JSON.stringify([h.at, h.word, h.rating, h.mode]);
        if (!reviews.has(key)) {
          current.history.push({ at: h.at, word: h.word, rating: h.rating, mode: h.mode });
          reviews.add(key);
        }
      }
    }
    current.history = current.history.sort((a, b) => a.at - b.at).slice(-20000);
    cloud.save(current);
    loadData(current);
    await cloud.flush();
    toast(`Imported ${count} guest words. Your existing account words were kept.`);
  }
  async function signOut() {
    await cloud.flush();
    const pending = cloud.dirty;
    await api('account/logout', {});
    if (!pending) {
      try {
        localStorage.removeItem(cacheKey(user.id));
      } catch {}
    }
    cloud.stop();
    user = null;
    loadGuest();
    refresh();
    toast(
      pending
        ? 'Signed out. Pending changes remain on this device until you sign into this account again.'
        : 'Signed out. You’re back in guest mode.',
    );
  }
  async function run(action) {
    if (busy) return;
    busy = true;
    $('#account-error').textContent = '';
    $('#account-error').className = '';
    dialog.querySelectorAll('button,input').forEach(el => (el.disabled = true));
    try {
      await action();
    } catch (error) {
      $('#account-error').textContent = error.message;
    } finally {
      busy = false;
      dialog.querySelectorAll('button,input').forEach(el => (el.disabled = false));
    }
  }
  async function enter(result) {
    // The account is authenticated before any cached account collection is loaded.
    let snapshot = await cloud.load(result.user);
    user = result.user;
    if (cloud.revision === 0 && !cloud.dirty && !snapshot.words.length) {
      snapshot = { words: structuredClone(starterWords), history: [] };
      cloud.save(snapshot);
    }
    loadData(snapshot);
    refresh();
    if (cloud.dirty && !cloud.conflict) void cloud.flush();
  }
  async function authenticate(event) {
    event.preventDefault();
    const name = $('#account-name')?.value,
      email = $('#account-email')?.value,
      password = $('#account-password')?.value,
      resetEmail = $('#account-reset-email')?.value;
    await run(async () => {
      if (mode === 'reset-request') {
        const result = await api('account/password-reset/request', { email: resetEmail });
        $('#account-form').remove();
        $('#back-to-login')?.remove();
        $('#account-error').className = 'ok';
        $('#account-error').textContent = result.message;
        return;
      }
      if (mode === 'set-password') {
        await api('account/password-reset/complete', { token: resetToken, password });
        resetToken = '';
        history.replaceState({}, '', location.pathname + location.hash);
        mode = 'login';
        draw();
        $('#account-error').className = 'ok';
        $('#account-error').textContent = 'Password updated. You can sign in now.';
        return;
      }
      let result;
      try {
        result =
          mode === 'create'
            ? await api('account/password/register', { name, email, password })
            : await api('account/password/login', { identifier: email, password });
      } catch (error) {
        if (error.code !== 'unconfirmed') throw error;
        pendingEmail = email.trim().toLowerCase();
        mode = 'check-email';
        draw();
        $('#account-error').textContent = error.message;
        return;
      }
      if (result.confirmEmail) {
        pendingEmail = result.confirmEmail;
        mode = 'check-email';
        draw();
        if (!result.emailSent)
          $('#account-error').textContent = 'The email did not send. Try “Send the link again” in a minute.';
        return;
      }
      await enter(result);
      draw();
      if (!cloud.conflict) dialog.close();
      toast('You’re signed in. Your account collection is ready.');
    });
  }
  // Profile page: signed-in people get a full page instead of the small dialog.
  const memberSince = () =>
    user?.createdAt
      ? new Date(user.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
      : '';
  const profileTabs = {
    profile: stats =>
      `<section class="profile-card"><div class="profile-identity"><span class="profile-avatar" aria-hidden="true">${escape(user.name.trim()[0] || '?').toUpperCase()}</span><div><h2>${escape(user.name)}</h2><p>${escape(user.email || '')}</p>${memberSince() ? `<p class="profile-muted">Member since ${memberSince()}</p>` : ''}</div></div><div class="profile-stats"><div><strong>${stats.words}</strong><span>words</span></div><div><strong>${stats.reviews}</strong><span>reviews</span></div><div><strong>${stats.streak}</strong><span>day streak</span></div></div></section>` +
      `<section class="profile-section"><h2>Your details</h2><form id="profile-name-form" class="profile-form"><label for="profile-name">Name</label><div class="profile-row"><input id="profile-name" maxlength="50" required autocomplete="name" value="${escape(user.name)}"><button class="button primary compact">Save name</button></div></form>` +
      `<form id="profile-email-form" class="profile-form"><label for="profile-email">Email</label><div class="profile-row"><input id="profile-email" type="email" maxlength="254" required autocomplete="email" value="${escape(user.email || '')}"><button class="button secondary compact">Save email</button></div><p class="hint">If you change it, we’ll send a link to confirm the new address.</p></form>` +
      (user.emailConfirmed === false
        ? `<div class="notice"><p>Confirm <strong>${escape(user.email)}</strong> with the link we sent. Until then, signing in on other devices won’t work.</p><button class="button secondary compact" id="profile-resend">Send the link again</button></div>`
        : '') +
      `</section>`,
    data: () =>
      `<section class="profile-section"><h2>Sync</h2><p class="profile-muted">${escape($('#sync-status').textContent || 'Saved to your account.')}</p>` +
      (cloud.conflict
        ? `<div class="notice"><p>Another device saved a different version. Export a backup before replacing either version.</p><button class="button secondary compact" id="profile-use-cloud">Use cloud version</button> <button class="button secondary compact" id="profile-use-local">Keep this device’s version</button></div>`
        : '') +
      `<button class="button secondary compact" id="profile-sync">Save now</button></section>` +
      `<section class="profile-section"><h2>Your words</h2><div class="profile-actions"><button class="button secondary compact" id="profile-export">Export my words</button><button class="button secondary compact" id="profile-import">Import a backup</button><button class="button secondary compact" id="profile-guest">Import guest words</button></div><p class="hint">Guest words are ones you saved on this device before signing in.</p></section>`,
    security: () =>
      `<section class="profile-section"><h2>Change password</h2><form id="profile-password-form" class="profile-form"><label for="profile-current">Current password</label><input id="profile-current" type="password" autocomplete="current-password" maxlength="128" required><label for="profile-new">New password</label><input id="profile-new" type="password" autocomplete="new-password" minlength="8" maxlength="128" required><label for="profile-repeat">Repeat new password</label><input id="profile-repeat" type="password" autocomplete="new-password" minlength="8" maxlength="128" required><p class="hint">At least 8 characters. Your other devices will be signed out.</p><button class="button primary compact">Update password</button></form></section>` +
      `<section class="profile-section"><h2>Sign out</h2><p class="profile-muted">Your words stay saved to your account.</p><button class="button secondary compact" id="profile-logout">Sign out</button></section>` +
      `<section class="profile-section danger-zone"><h2>Delete account</h2><p>This deletes your account and every word saved to it. It can’t be undone, so export your words first if you want to keep them.</p><form id="profile-delete-form" class="profile-form"><label for="profile-delete-password">Password</label><input id="profile-delete-password" type="password" autocomplete="current-password" maxlength="128" required><label class="profile-check"><input type="checkbox" id="profile-delete-sure" required> I understand this can’t be undone</label><button class="button danger compact">Delete my account</button></form></section>`,
  };
  async function runOnPage(action) {
    const status = $('#profile-status');
    if (busy) return;
    busy = true;
    status.textContent = '';
    status.className = '';
    $('#main').querySelectorAll('.profile-panel button, .profile-panel input').forEach(el => (el.disabled = true));
    try {
      await action(status);
    } catch (error) {
      status.className = 'error';
      status.textContent = error.message;
    } finally {
      busy = false;
      $('#main').querySelectorAll('.profile-panel button, .profile-panel input').forEach(el => (el.disabled = false));
    }
  }
  function bindProfile(tab, rerender) {
    const on = (selector, event, handler) => {
      const el = $(selector);
      if (el) el[event] = handler;
    };
    const submit = (selector, action) =>
      on(selector, 'onsubmit', event => {
        event.preventDefault();
        runOnPage(action);
      });
    submit('#profile-name-form', async () => {
      user = (await api('account/profile', { name: $('#profile-name').value })).user;
      refresh();
      rerender();
      toast('Name updated.');
    });
    submit('#profile-email-form', async () => {
      user = (await api('account/contact', { email: $('#profile-email').value })).user;
      rerender();
      toast(user.emailConfirmed ? 'Email updated.' : 'Email updated. Check your inbox to confirm it.');
    });
    on('#profile-resend', 'onclick', () =>
      runOnPage(async status => {
        status.className = 'ok';
        status.textContent = (await api('account/confirm/resend', { email: user.email })).message;
      }),
    );
    on('#profile-sync', 'onclick', () =>
      runOnPage(async () => {
        await cloud.flush();
        rerender();
      }),
    );
    on('#profile-use-cloud', 'onclick', () => runOnPage(async () => loadData(await cloud.resolve(false))));
    on('#profile-use-local', 'onclick', () => runOnPage(async () => loadData(await cloud.resolve(true))));
    on('#profile-export', 'onclick', () => $('#export').click());
    on('#profile-import', 'onclick', () => $('#import-backup').click());
    on('#profile-guest', 'onclick', () => runOnPage(importGuestWords));
    submit('#profile-password-form', async status => {
      if ($('#profile-new').value !== $('#profile-repeat').value)
        throw Error('The new passwords don’t match.');
      await api('account/password/change', {
        currentPassword: $('#profile-current').value,
        newPassword: $('#profile-new').value,
      });
      $('#profile-password-form').reset();
      status.className = 'ok';
      status.textContent = 'Password updated. Your other devices have been signed out.';
    });
    on('#profile-logout', 'onclick', () =>
      runOnPage(async () => {
        await signOut();
        leaveProfile();
      }),
    );
    submit('#profile-delete-form', async () => {
      await api('account/delete', { password: $('#profile-delete-password').value });
      try {
        localStorage.removeItem(cacheKey(user.id));
      } catch {}
      cloud.stop();
      user = null;
      loadGuest();
      refresh();
      leaveProfile();
      toast('Your account was deleted. You’re back in guest mode.');
    });
  }
  $('#account-open').onclick = () => (user ? openProfile() : open());
  window.addEventListener('online', () => {
    void cloud.flush();
  });
  window.addEventListener('beforeunload', event => {
    if (user && cloud.dirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void cloud.flush();
  });
  return {
    get user() {
      return user;
    },
    save: data => cloud.save(data),
    profileTab: (tab, stats) => profileTabs[tab](stats),
    bindProfile,
    async initialize() {
      api('config')
        .then(config => {
          resetAvailable = Boolean(config.passwordResetAvailable);
        })
        .catch(() => {});
      if (confirmToken) {
        // Opened from the confirmation email: confirm, sign in, and drop the token from the address.
        history.replaceState({}, '', location.pathname + location.hash);
        try {
          await enter(await api('account/confirm/complete', { token: confirmToken }));
          toast('Email confirmed. You’re signed in and your words will sync.');
        } catch (error) {
          mode = 'login';
          draw();
          dialog.showModal();
          $('#account-error').textContent = error.message;
        }
        confirmToken = '';
      } else if (!resetToken)
        try {
          const result = await api('account/me');
          if (result.user) await enter(result);
        } catch {}
      refresh();
      if (resetToken) {
        mode = 'set-password';
        draw();
        dialog.showModal();
      }
    },
  };
}
