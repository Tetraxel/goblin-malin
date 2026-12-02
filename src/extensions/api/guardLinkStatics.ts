/**
 * The static methods of a provider that read links are called for **every** link of every platform (a paste, an
 * import): one that throws, or answers something else than it should, must only mean "not a link of mine".
 */
export function guardLinkStatics(providerClass: object, report: (message: string) => void): void {
    const reported = new Set<string>();
    const guard = <T>(method: string, accepts: (value: unknown) => boolean, fallback: T): void => {
        const original = (providerClass as Record<string, unknown>)[method];
        if (typeof original !== "function") return;
        const failed = (why: string) => {
            // Said once: a parser that always fails would otherwise fill the log at every paste.
            if (reported.has(method)) return;
            reported.add(method);
            report(`${method} ${why}; its answer is ignored`);
        };
        Object.defineProperty(providerClass, method, {
            configurable: true,
            writable: true,
            value: (input: string): unknown => {
                try {
                    const value = original.call(providerClass, input) as unknown;
                    if (accepts(value)) return value;
                    failed("answered something of the wrong type");
                } catch (error) {
                    failed(`failed: ${error instanceof Error ? error.message : error}`);
                }
                return fallback;
            },
        });
    };
    const nothing = (value: unknown) => value === null || value === undefined;
    guard("parseUrl", (v) => nothing(v) || typeof v === "object", null);
    guard("findLinks", (v) => Array.isArray(v) && v.every((link) => typeof link === "string"), [] as string[]);
    guard("resolveLink", (v) => nothing(v) || typeof (v as PromiseLike<unknown>).then === "function", null);
}
