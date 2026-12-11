import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isPrivateAddress, publicHttpsUrlError } from "../src/url-safety";

describe("isPrivateAddress", () => {
  test("flags internal IPv4 ranges", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1",
      "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::ffff:10.0.0.1"]) {
      assert.equal(isPrivateAddress(ip), true, ip);
    }
  });

  test("flags internal IPv6 ranges", () => {
    for (const ip of ["::1", "::", "fd00::1", "fc12::1", "fe80::1", "[::1]", "ff02::1"]) {
      assert.equal(isPrivateAddress(ip), true, ip);
    }
  });

  test("allows public addresses", () => {
    for (const ip of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "hooks.slack.com"]) {
      assert.equal(isPrivateAddress(ip), false, ip);
    }
  });
});

describe("publicHttpsUrlError", () => {
  test("accepts public https URLs", () => {
    assert.equal(publicHttpsUrlError("https://hooks.slack.com/services/T000/B000/xyz"), null);
    assert.equal(publicHttpsUrlError("https://boards.greenhouse.io/stripe"), null);
    assert.equal(publicHttpsUrlError("https://example.com:443/hook"), null);
  });

  test("rejects non-https, credentials and odd ports", () => {
    assert.match(publicHttpsUrlError("http://example.com/hook") ?? "", /https/);
    assert.match(publicHttpsUrlError("https://user:pass@example.com") ?? "", /credentials/);
    assert.match(publicHttpsUrlError("https://example.com:8080/") ?? "", /port/);
    assert.match(publicHttpsUrlError("not a url") ?? "", /valid URL/);
  });

  test("rejects internal hosts", () => {
    for (const url of [
      "https://localhost/hook", "https://127.0.0.1/", "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.5/", "https://[::1]/", "https://redis/", "https://db.internal/",
      "https://printer.local/", "https://metadata.google.internal/",
    ]) {
      assert.match(publicHttpsUrlError(url) ?? "", /public internet address/, url);
    }
  });
});
