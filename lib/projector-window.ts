function currentProjectorUrl(screen: Window, url: URL) {
  try {
    const current = new URL(screen.location.href);
    if (current.origin === url.origin && current.pathname === url.pathname && !current.search) return current;
  } catch {
    // The named window can be on another origin.
  }
  return null;
}

export function updateProjectorFragment(screen: Window, path: string, fragment: URLSearchParams) {
  const url = new URL(path, window.location.origin);
  const current = currentProjectorUrl(screen, url);
  if (!current) return;

  const params = new URLSearchParams(current.hash.slice(1));
  fragment.forEach((value, name) => params.set(name, value));
  if (params.toString() !== current.hash.slice(1)) screen.location.hash = params.toString();
}

export function openEventProjector(slug: string, fragment = new URLSearchParams()) {
  const url = new URL(`/${encodeURIComponent(slug)}/screen`, window.location.origin);
  const screen = window.open('', `eventox-projector-${encodeURIComponent(slug)}`);
  if (!screen) return null;

  if (currentProjectorUrl(screen, url)) {
    if (fragment.size) updateProjectorFragment(screen, url.pathname, fragment);
  } else {
    url.hash = fragment.toString();
    screen.location.href = url.href;
  }
  screen.focus();
  return screen;
}
