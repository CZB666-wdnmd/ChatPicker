(() => {
  'use strict';
  const enabled = sessionStorage.getItem('cp:classic:v1') === '1';
  if (!enabled) return;

  // Change only the two presentation flags in the page's bootstrap copy.
  // Never change the server's model catalog, access checks or outgoing data.
  const flags = /(\\?"merged_picker(?:_existing_chats)?\\?"\s*:\s*)true/g;
  const observer = new MutationObserver(patch);
  function patch() {
    const script = document.getElementById('client-bootstrap');
    if (!script?.textContent) return;
    const before = script.textContent;
    const after = before.replace(flags, '$1false');
    if (before !== after) {
      try {
        JSON.parse(after);
        script.textContent = after;
      } catch { return; }
    }
    observer.disconnect();
  }
  observer.observe(document, {childList: true, subtree: true});
  patch();
  document.addEventListener('DOMContentLoaded', () => observer.disconnect(), {once:true});
})();
