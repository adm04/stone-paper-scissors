import test from 'node:test';
import assert from 'node:assert/strict';
import { codeFrom } from '../src/rules.js';

test('a room code is found in whatever gets pasted', () => {
  for (const text of ['AB2CD', 'ab2cd', ' AB 2CD ', 'AB-2CD', 'https://example.com/?room=ab2cd', 'Stone paper scissors. Come and play. https://example.com/?x=1&room=AB2CD#a', 'the code is AB2CD', 'AB2CDE'.slice(0, 5)]) {
    assert.equal(codeFrom(text), 'AB2CD', text);
  }
  assert.equal(codeFrom('ab'), 'AB');
  assert.equal(codeFrom(''), '');
});
