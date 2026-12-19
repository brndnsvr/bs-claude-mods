import { expect, test } from 'claude-code/testing'

import { NORD_PROBLEMS } from '../hooks/register'

test('the colors are ones Desktop will paint', () => {
  expect(NORD_PROBLEMS.filter(line => line.startsWith("Desktop won't paint"))).toEqual([])
})
