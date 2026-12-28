/** The channels: who hears what on a Redis that more than one program uses. */
import { Redis } from 'ioredis';
import { afterAll, expect, test } from 'vitest';
import { busOf, channels } from '../bus.ts';
import { someId, until } from './parts.ts';

const open: Redis[] = [];
const program = (keyPrefix?: string) => {
  const redis = new Redis('redis://127.0.0.1:6379/0', { keyPrefix });
  open.push(redis);
  return redis;
};
afterAll(() => {
  for (const redis of open) redis.disconnect();
});

test('a program hears its own channel, and not that of another program on the same Redis', async () => {
  // The same organization in both, as the sample organizations are in every test database.
  const channel = channels.events(someId());
  const [one, two, bare] = [program(`${someId()}:`), program(`${someId()}:`), program()];
  const heard: string[] = [];
  await busOf(one).subscribe(channel, (message) => heard.push(`one ${message}`));
  await busOf(two).subscribe(channel, (message) => heard.push(`two ${message}`));
  await busOf(bare).subscribe(channel, (message) => heard.push(`bare ${message}`));
  await busOf(two).publish(channel, '1');
  await busOf(bare).publish(channel, '2');
  await busOf(one).publish(channel, '3');
  // Redis hands messages on in the order they were published, so the last one closes the list.
  await until(() => heard.includes('one 3'));
  await until(() => heard.length >= 3);
  expect(heard.sort()).toEqual(['bare 2', 'one 3', 'two 1']);
});
