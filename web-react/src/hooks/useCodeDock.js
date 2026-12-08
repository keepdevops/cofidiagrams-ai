// State of the Editor's code bar. Called from App, so it survives tab switches.

import { useMemo } from 'react';
import useDiagramCheck from './useDiagramCheck.js';
import useGetCode from './useGetCode.js';
import useTryIt from './useTryIt.js';
import { dockBlock } from '../lib/compute/dock.js';
import { replaceBlock } from '../lib/compute/leanFixes.js';

export default function useCodeDock({ text, setText, setStatus }) {
  const block = useMemo(() => dockBlock(text), [text]);
  const { verdict, failure } = useDiagramCheck(block ? block.code : null);
  const code = useGetCode(block ? block.code : null);
  const tryIt = useTryIt(block ? block.code : null, Boolean(verdict?.ready));

  const fix = () => {
    const { src, problem } = replaceBlock(text, block.code, verdict.fixed);
    if (problem) { setStatus(problem, 'warn'); return; }
    setText(src);
  };

  return { block, verdict, failure, fix, code, tryIt };
}
