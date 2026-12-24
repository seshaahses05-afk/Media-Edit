// Windows / Node error texts in plain words (QA, 5 Nov 2026): "ENOENT: no such file or directory, scandir '…'" is
// what the system says; a person needs to know what happened and what to do.

/** The error in plain words (the system's own text is kept only when it is not one of the common ones). */
export function plainError(raw: string): string {
  const s = String(raw ?? '');
  if (/ENOENT/i.test(s)) return 'It is not there any more: it was moved, renamed or deleted, or its drive is not connected.';
  if (/EACCES|EPERM/i.test(s)) return 'Windows does not let the app read it. Check its permissions, or copy it to a folder of your own.';
  if (/ENOTDIR/i.test(s)) return 'This is a file, not a folder.';
  if (/EBUSY/i.test(s)) return 'Another program is using it right now. Close that program and try again.';
  if (/ENOTCONN|EHOSTUNREACH|ETIMEDOUT|ENETUNREACH|EIO/i.test(s)) return 'Its drive or network place cannot be reached right now. Check that it is connected, then try again.';
  // Anything else: the system's words without the code in front.
  return s.replace(/^[A-Z]+:\s*/, '').replace(/,\s*\w+\s+'[^']*'$/, '');
}
