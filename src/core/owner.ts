import os from 'os';

export const OWNER_LABEL = 'proofrun.owner';
export const EXPIRY_LABEL = 'proofrun.expires';
export const ownerId = `${process.pid}@${os.hostname()}`;
