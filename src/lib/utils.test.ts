import { describe, expect, it } from 'vitest';
import { josaRo } from './utils';

describe('josaRo', () => {
  it('picks 로 or 으로 from the last syllable', () => {
    expect(['성수 스테이 호텔', '서울숲', '서울', 'ABC'].map(josaRo)).toEqual(['성수 스테이 호텔로', '서울숲으로', '서울로', 'ABC(으)로']);
  });
});
