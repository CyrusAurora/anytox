declare const __ANYTOX_VERSION__: string | undefined;

export const VERSION =
  typeof __ANYTOX_VERSION__ === 'string' && __ANYTOX_VERSION__ !== ''
    ? __ANYTOX_VERSION__
    : '0.0.0';
