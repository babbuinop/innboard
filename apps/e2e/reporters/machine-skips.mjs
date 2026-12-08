// Prints "machine-skipped: N" at the end of a run: the specs skipped because this computer has no LAN address.
// A spec that skips itself outside its own project ("A TV only") is by design and is not counted;
// `pnpm e2e:release` records this number in its proof (scripts/e2e-release.mjs).
/* global console */
export default class MachineSkips {
  count = 0;

  onTestEnd(test, result) {
    if (result.status !== 'skipped') return;
    if (test.annotations.some((a) => a.type === 'skip' && /LAN address/.test(a.description ?? '')))
      this.count += 1;
  }

  onEnd() {
    // eslint-disable-next-line no-console -- the line e2e-release reads from stdout
    console.log(`machine-skipped: ${this.count}`);
  }

  printsToStdio() {
    return false;
  }
}
