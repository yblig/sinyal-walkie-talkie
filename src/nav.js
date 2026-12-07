import { create } from 'zustand';
export const useNav = create(() => ({ tab: 'kanal', stack: [] }));
export const nav = {
  push(screen, props = {}) { useNav.setState(s => ({ stack: [...s.stack, { key: Date.now() + Math.random(), screen, props }] })); },
  pop() { useNav.setState(s => ({ stack: s.stack.slice(0, -1) })); },
  tab(t) { useNav.setState({ tab: t, stack: [] }); }
};
window.__nav = nav;
