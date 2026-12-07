// Nitro listens before async plugins finish; requests wait on this until start-up (migrations, import, accounts) is done.
export const startup: { ready: boolean, error: string | null } = { ready: false, error: null }
