/** Where Google and Facebook serve profile pictures from. */
const PICTURE_HOSTS = [
  /^lh\d\.googleusercontent\.com$/,
  /^graph\.facebook\.com$/,
  /^platform-lookaside\.fbsbx\.com$/,
  /^[a-z0-9.-]+\.fbcdn\.net$/,
];

/**
 * The picture from a social login, or null unless Google or Facebook serves
 * it. People can set any link in their login profile, and other shoppers'
 * browsers load it next to reviews and questions.
 */
export function providerPicture(url: string | null | undefined): string | null {
  if (!url || url.length > 2000) {
    return null;
  }
  try {
    const { protocol, hostname, port, username, password } = new URL(url);
    const plain = protocol === 'https:' && !port && !username && !password;
    return plain && PICTURE_HOSTS.some((host) => host.test(hostname)) ? url : null;
  } catch {
    return null;
  }
}
