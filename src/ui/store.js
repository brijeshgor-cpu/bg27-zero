// Settings, statistics and the match in progress, kept in localStorage. Every read and write fails safely.
const KEY = { set: 'bg27zero.settings', stats: 'bg27zero.stats', match: 'bg27zero.match' };
export const DEFAULT_SETTINGS = { theme: 'dark', opponents: 3, level: 'normal', target: 500, echo: true, stack: false, pace: 'normal', sound: true, sort: true };
export const DEFAULT_STATS = { matches: 0, wins: 0, rounds: 0, roundWins: 0, bestRound: 0, echoes: 0, caught: 0, catches: 0,
  modes: {}, survivalBest: 0, titles: 0, daily: {} };

const read = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch (e) { return { ...d }; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode or full */ } };

export const loadSettings = () => read(KEY.set, DEFAULT_SETTINGS);
export const saveSettings = (s) => write(KEY.set, s);
export const loadStats = () => read(KEY.stats, DEFAULT_STATS);
export const saveStats = (s) => write(KEY.stats, s);
export function loadMatch() { try { return JSON.parse(localStorage.getItem(KEY.match) || 'null'); } catch (e) { return null; } }
export const saveMatch = (m) => write(KEY.match, m);
export function clearMatch() { try { localStorage.removeItem(KEY.match); } catch (e) { /* ignore */ } }
