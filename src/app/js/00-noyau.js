'use strict';
// numéro de l'outil, écrit par le build depuis version.json (voir build/release.py)
const APP_VERSION = { n: '__APP_VERSION_N__', date: '__APP_VERSION_DATE__' };
const appVersionLabel = () => 'v' + APP_VERSION.n + ' · ' + (/^\d{4}-\d{2}-\d{2}$/.test(APP_VERSION.date) ? new Date(APP_VERSION.date + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : APP_VERSION.date);
const P = window.DepParser;
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// réglages mémorisés : préfixés par l'identifiant du fichier (outil hors ligne), pour que deux projets ouverts
// depuis le disque ne partagent pas leurs réglages
const NSP = window.__ns ? window.__ns + ':' : '';
const store = { get(k) { try { return localStorage.getItem(NSP + k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(NSP + k, v); } catch (e) {} } };

