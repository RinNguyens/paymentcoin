import { isSanctioned, sanctionsStatus } from "../lib/sanctions.ts";

process.env.SANCTIONED_ADDRESSES =
  "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa, 0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

console.log("sanctions status:", sanctionsStatus());
console.log(
  "blocked (in list):",
  isSanctioned("0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
);
console.log(
  "allow  (not in list):",
  isSanctioned("0xcccccccccccccccccccccccccccccccccccccccc"),
);
console.log("allow  (empty):", isSanctioned(""));
