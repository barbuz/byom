const BASE_TITLE = 'Muaps — Maps usually are paper sheets';

// Hash routing means every route is one document to a crawler, so the title is
// the only per-route signal a bookmark, a tab or a pasted link carries.
const VIEW_TITLES = {
  about: 'About — Muaps',
  demo: 'How Muaps works — Muaps',
  'add-muap': 'Open a map you were sent — Muaps',
  feedback: 'Feedback — Muaps',
};

// The viewer keeps the base title: the map name lives in MapViewer, and a
// single writer for document.title is worth more than a per-map tab label.
export function pageTitle(view) {
  return VIEW_TITLES[view] ?? BASE_TITLE;
}
