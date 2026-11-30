export const codeSequence = Object.freeze(['Numpad0', 'Numpad1', 'Numpad1', 'Numpad3', 'Numpad1', 'Numpad4']);
export const sequenceWindowMs = 30_000;

export function watchCodeShortcut(open, target = window, now = () => performance.now()) {
  let index = 0;
  let startedAt = 0;
  function reset() {
    index = 0;
    startedAt = 0;
  }

  target.addEventListener('blur', reset);
  target.addEventListener('keydown', event => {
    if (event.repeat) return;
    const elapsed = now();
    if (index > 0 && elapsed - startedAt > sequenceWindowMs) reset();
    const typing = event.target?.closest?.('input, textarea, select, [contenteditable], [role="textbox"]');
    if (event.defaultPrevented || typing || event.isComposing || event.ctrlKey || event.altKey ||
        event.metaKey || event.shiftKey) {
      reset();
      return;
    }

    if (event.code !== codeSequence[index]) {
      reset();
      if (event.code !== codeSequence[0]) return;
    }
    if (index === 0) startedAt = elapsed;
    index += 1;
    if (index === codeSequence.length) {
      reset();
      open();
    }
  });
}
