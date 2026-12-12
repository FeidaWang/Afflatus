/** Worlds 2026 page: shared bilingual engine, page logic, navigation. */
import '../lib/i18n.js';
import './worldsUniverseEntry.js';
import '../lib/nav.js';

// Load the tournament code alongside its data when the arena approaches.
const panels = Array.from(document.querySelectorAll('#competition [data-panel]'), el => el.dataset.panel);
function loadTournament() {
  void import('./worlds.js');
}

function observeCompetitionEntry() {
  const comp = document.getElementById('competition');
  if (!comp) {
    loadTournament();
    return;
  }
  const hash = location.hash.slice(1);
  if (hash === 'competition' || panels.includes(hash) || !('IntersectionObserver' in window)) {
    loadTournament();
    return;
  }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      comp.removeEventListener('focusin', loadTournament);
      loadTournament();
    }
  }, { rootMargin: '1200px 0px' });
  comp.addEventListener('focusin', loadTournament, { once: true });
  comp.addEventListener('pointerdown', loadTournament, { once: true });
  window.addEventListener('hashchange', () => {
    const h = location.hash.slice(1);
    if (h === 'competition' || panels.includes(h)) loadTournament();
  });
  io.observe(comp);
}

observeCompetitionEntry();
