import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkEmbedCompatibility,
  getEmbedUrlCompat,
} from '../src/services/appCompatibility.service.js';

describe('AppCompatibilityService', () => {
  it('transforms embeddable YouTube and Spotify URLs', () => {
    const yt = checkEmbedCompatibility('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal(yt.status, 'embeddable');
    assert.equal(yt.embedUrl, 'https://www.youtube.com/embed/dQw4w9WgXcQ');

    const sp = checkEmbedCompatibility('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');
    assert.equal(sp.status, 'embeddable');
    assert.equal(
      sp.embedUrl,
      'https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M',
    );
    assert.equal(
      getEmbedUrlCompat('https://youtu.be/dQw4w9WgXcQ'),
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
    );
  });

  it('classifies established restricted sites as blocked without guessing', () => {
    for (const url of [
      'https://mail.google.com/mail/u/0/#inbox',
      'https://github.com/openai',
      'https://www.linkedin.com/feed/',
      'https://www.figma.com/files',
    ]) {
      const res = checkEmbedCompatibility(url);
      assert.equal(res.status, 'blocked', `Expected blocked for ${url}`);
      assert.equal(res.embedUrl, null);
    }
  });

  it('classifies unknown third-party sites as unknown for live iframe probing', () => {
    const res = checkEmbedCompatibility('https://docs.example.org/handbook');
    assert.equal(res.status, 'unknown');
    assert.equal(res.embedUrl, 'https://docs.example.org/handbook');
  });

  it('detects external desktop protocols and blocks unsafe schemes', () => {
    const vscode = checkEmbedCompatibility('vscode://file/c:/repo');
    assert.equal(vscode.status, 'external_protocol');
    assert.equal(vscode.embedUrl, null);

    const xss = checkEmbedCompatibility('javascript:alert(1)');
    assert.equal(xss.status, 'invalid');
    assert.equal(xss.embedUrl, null);
  });
});
