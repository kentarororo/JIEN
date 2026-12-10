import assert from 'node:assert/strict';
import test from 'node:test';

import {
  authKindAfterGoingOffline,
  isQaSignInPath,
  qaSignInFailureMessage,
  qaSignInInputError,
} from './web-auth-state.ts';

test('an authenticated web session remains mounted when connectivity drops', () => {
  assert.equal(authKindAfterGoingOffline('ready'), 'ready');
});

test('an unresolved web session still asks for connectivity', () => {
  assert.equal(authKindAfterGoingOffline('loading'), 'offline');
  assert.equal(authKindAfterGoingOffline('signed_out'), 'offline');
  assert.equal(authKindAfterGoingOffline('error'), 'offline');
});

test('only the unlisted QA path opens tester sign-in', () => {
  assert.equal(isQaSignInPath('/qa-sign-in'), true);
  assert.equal(isQaSignInPath('/qa-sign-in/'), true);
  assert.equal(isQaSignInPath('/QA-Sign-In'), true);
  assert.equal(isQaSignInPath('/'), false);
  assert.equal(isQaSignInPath('/today'), false);
  assert.equal(isQaSignInPath('/qa-sign-in-extra'), false);
  assert.equal(isQaSignInPath('/settings/qa-sign-in'), false);
  assert.equal(isQaSignInPath(''), false);
  assert.equal(isQaSignInPath(null), false);
  assert.equal(isQaSignInPath(undefined), false);
});

test('tester sign-in input is checked before any network call', () => {
  assert.equal(qaSignInInputError('', 'secret'), 'Enter the tester email.');
  assert.equal(qaSignInInputError('not-an-email', 'secret'), 'That email doesn’t look right.');
  assert.equal(qaSignInInputError('qa@jien.test', ''), 'Enter the tester password.');
  assert.equal(qaSignInInputError('  qa@jien.test ', 'secret'), null);
});

test('Supabase sign-in failures map to plain next steps', () => {
  assert.equal(qaSignInFailureMessage(new Error('Invalid login credentials')), 'Email or password is wrong.');
  assert.match(qaSignInFailureMessage(new Error('Email not confirmed')), /Confirm it in Supabase Auth/);
  assert.match(qaSignInFailureMessage(new Error('Email logins are disabled')), /Turn on the Email provider/);
  assert.match(qaSignInFailureMessage(new TypeError('Failed to fetch')), /Check the connection/);
  assert.equal(qaSignInFailureMessage(undefined), 'Sign-in didn’t finish. Try again.');
});
