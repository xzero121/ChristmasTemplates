/* Small Bootstrap UI helpers shared by both pages: toasts, confirm dialog, busy state. */
(function (global) {
  'use strict';

  function container() {
    let c = document.getElementById('lkToasts');
    if (!c) {
      c = document.createElement('div');
      c.id = 'lkToasts';
      c.className = 'toast-container position-fixed bottom-0 end-0 p-3';
      document.body.appendChild(c);
    }
    return c;
  }

  const ICON = { success: 'check-circle-fill', danger: 'exclamation-octagon-fill', warning: 'exclamation-triangle-fill', info: 'info-circle-fill' };
  const COLOR = { success: 'text-success', danger: 'text-danger', warning: 'text-warning', info: 'text-info' };

  function toast(message, type = 'info', delay = 4500) {
    const t = document.createElement('div');
    t.className = 'toast align-items-center border-0';
    t.style.background = 'var(--lk-panel-2)';
    t.setAttribute('role', 'status');
    t.innerHTML = `<div class="d-flex"><div class="toast-body d-flex gap-2 align-items-start">
      <i class="bi bi-${ICON[type] || ICON.info} ${COLOR[type] || ''}"></i><span></span></div>
      <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button></div>`;
    t.querySelector('span').textContent = message;
    container().appendChild(t);
    const bt = new bootstrap.Toast(t, { delay });
    t.addEventListener('hidden.bs.toast', () => t.remove());
    bt.show();
  }

  /** Promise<boolean> confirm built on a Bootstrap modal (no native dialogs). */
  function confirmBox(message, { title = 'Please confirm', ok = 'Continue', okClass = 'btn-primary' } = {}) {
    return new Promise(resolve => {
      const m = document.createElement('div');
      m.className = 'modal fade';
      m.tabIndex = -1;
      m.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content">
        <div class="modal-header"><h5 class="modal-title"></h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body"></div>
        <div class="modal-footer"><button class="btn btn-soft" data-bs-dismiss="modal">Cancel</button>
        <button class="btn ${okClass}" data-ok>${ok}</button></div></div></div>`;
      m.querySelector('.modal-title').textContent = title;
      m.querySelector('.modal-body').textContent = message;
      document.body.appendChild(m);
      const modal = new bootstrap.Modal(m);
      let result = false;
      m.querySelector('[data-ok]').addEventListener('click', () => { result = true; modal.hide(); });
      m.addEventListener('hidden.bs.modal', () => { m.remove(); resolve(result); });
      modal.show();
    });
  }

  /** Disable a button and show a spinner + label while `fn` runs. */
  async function busy(btn, label, fn) {
    const html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span><span data-l></span>`;
    btn.querySelector('[data-l]').textContent = label;
    const set = text => { const l = btn.querySelector('[data-l]'); if (l) l.textContent = text; };
    try { return await fn(set); } finally { btn.disabled = false; btn.innerHTML = html; }
  }

  /** Make a .lk-drop label accept drag-and-drop into its file input. */
  function wireDrop(label) {
    const input = label.querySelector('input[type=file]');
    ['dragenter', 'dragover'].forEach(ev => label.addEventListener(ev, e => { e.preventDefault(); label.classList.add('dragover'); }));
    ['dragleave', 'drop'].forEach(ev => label.addEventListener(ev, e => { e.preventDefault(); label.classList.remove('dragover'); }));
    label.addEventListener('drop', e => {
      if (!e.dataTransfer.files.length) return;
      const dt = new DataTransfer();
      for (const f of e.dataTransfer.files) { if (input.multiple || !dt.files.length) dt.items.add(f); }
      input.files = dt.files;
      input.dispatchEvent(new Event('change'));
    });
  }

  global.LetterUI = { toast, confirmBox, busy, wireDrop };
})(window);
