import pkg from '../package.json' with { type: 'json' };

export const APPLICATION_VERSION: string = pkg.version;
