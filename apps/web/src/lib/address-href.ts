/** Internal route for an address (contract or wallet). Route normalises to lowercase. */
export const addressHref = (a: string) => `/address/${a.toLowerCase()}`;
