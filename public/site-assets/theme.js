try {
  const savedTheme = localStorage.getItem('grid-master-theme');
  if (savedTheme === 'light' || savedTheme === 'dark') {
    document.documentElement.dataset.theme = savedTheme;
  }
} catch {
  // Keep the default dark theme when browser storage is unavailable.
}
