// Only included in the Android package. The system Downloads folder owns saved copies.
(() => {
  const native = window.DiveStudioFiles;
  let busy = false;
  async function save(blob, name, share) {
    if (busy) throw Error('Another file is being saved.');
    busy = true;
    const status = document.querySelector('#nativeStatus');
    status.textContent = 'Saving to Downloads…';
    let started = false;
    try {
      started = native.begin(name, blob.type, blob.size);
      if (!started) throw Error('Could not create the output in Downloads. Check free space.');
      const chunkSize = 48 * 1024;
      for (let pos = 0; pos < blob.size; pos += chunkSize) {
        const data = new Uint8Array(await blob.slice(pos, pos + chunkSize).arrayBuffer());
        if (!native.append(btoa(String.fromCharCode(...data)))) throw Error('Could not write to Downloads.');
      }
      if (!native.finish(share)) throw Error('Could not finish saving the file.');
      status.textContent = 'Saved to Downloads/Dive Studio.';
    } catch (error) {
      status.textContent = error.message;
      throw error;
    } finally {
      if (started) native.abort();
      busy = false;
    }
  }

  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[download]');
    if (!link || !link.href.startsWith('blob:' + location.origin + '/')) return;
    event.preventDefault();
    fetch(link.href).then(response => response.blob()).then(blob => save(blob, link.download, false))
      .catch(error => { document.querySelector('#nativeStatus').textContent = error.message; });
  }, true);

  Object.defineProperties(navigator, {
    canShare: {value: data => data?.files?.length === 1},
    share: {value: async data => { const [file] = data.files; await save(file, file.name, true); }}
  });
})();
