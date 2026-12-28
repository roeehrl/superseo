import { adminOperations, mainOperations } from '@superseo/api-contract/registry';
import { expect, test } from 'vitest';
import { neverKinds } from '../page.ts';
import { pagePolicy } from '../style.ts';
import { words } from '../words.ts';

test('every kind of line that only a person calls has its sentence, on each server', () => {
  expect(Object.keys(words.neverBy.main).sort()).toEqual(neverKinds(mainOperations).sort());
  expect(Object.keys(words.neverBy.admin).sort()).toEqual(neverKinds(adminOperations).sort());
});

test('the policy names the origin that the form may lead to', () => {
  expect(pagePolicy(null)).toContain("form-action 'self';");
  expect(pagePolicy('https://agent.example/cb?a=1')).toContain("form-action 'self' https://agent.example;");
  // An IPv6 address has no form in a policy.
  expect(pagePolicy('http://[::1]:9/cb')).toContain("form-action 'self' http:;");
});
