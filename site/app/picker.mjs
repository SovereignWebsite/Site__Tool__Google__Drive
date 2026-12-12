// The Google script is loaded on demand, only on the live Browse page.
let loading;

function loadPicker() {
  if (globalThis.google?.picker) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const timeout = setTimeout(reject, 20000);
      script.src = 'https://apis.google.com/js/api.js';
      script.onerror = () => { clearTimeout(timeout); reject(); };
      script.onload = () => {
        try {
          globalThis.gapi.load('picker', {
            callback: () => { clearTimeout(timeout); resolve(); },
            onerror: () => { clearTimeout(timeout); reject(); }
          });
        } catch { clearTimeout(timeout); reject(); }
      };
      document.head.append(script);
    }).catch(() => {
      loading = null;
      throw new Error('Google Picker did not load. Try again or continue with accessible files.');
    });
  }
  return loading;
}

export function createPicker(drive, cfg) {
  let stopped = false;
  let cancel;
  return {
    stop() { stopped = true; cancel?.(); },
    async pick() {
      await loadPicker();
      if (stopped) return [];
      const token = await drive.token();
      if (stopped) return [];
      if (!token) throw Object.assign(new Error('Sign-in ended.'), { status: 401 });
      return new Promise((resolve, reject) => {
        const api = globalThis.google.picker;
        const view = new api.DocsView().setIncludeFolders(true).setSelectFolderEnabled(true);
        let widget;
        let done = false;
        function finish(ids, error) {
          if (done) return;
          done = true;
          cancel = null;
          if (error) reject(error);
          else resolve(ids);
          try { widget?.dispose(); } catch { /* A closed widget cannot block sign-out. */ }
        }
        try {
          widget = new api.PickerBuilder().addView(view)
            .setOAuthToken(token).setDeveloperKey(cfg.apiKey).setAppId(cfg.appId)
            .setCallback(event => {
              if (event.action === api.Action.PICKED) finish((event.docs || []).map(file => file.id));
              else if (event.action === api.Action.CANCEL) finish([]);
              else if (event.action === 'error') finish([], new Error('Google Picker could not complete the selection.'));
            }).build();
          cancel = () => finish([]);
          widget.setVisible(true);
        } catch {
          finish([], new Error('Could not open Google Picker. Check the Picker set-up.'));
        }
      });
    }
  };
}
