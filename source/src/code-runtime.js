import variant from '@jitl/quickjs-singlefile-browser-release-sync';
import {newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core';
import {transform} from 'sucrase';
import {runRedmont} from './redmont-script.js';

const maxOutput = 32 * 1024;
const maxRuntimeMs = 1_500;

async function runJavaScript({source, language, path, stdin}, print) {
  const vm = await newQuickJSWASMModuleFromVariant(variant);
  const runtime = vm.newRuntime();
  const deadline = performance.now() + maxRuntimeMs;
  const lines = stdin ? stdin.split(/\r?\n/) : [];
  let line = 0;
  runtime.setMemoryLimit(24 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  runtime.setInterruptHandler(() => performance.now() >= deadline);
  const context = runtime.newContext();

  try {
    const append = context.newFunction('append', value => {
      print(context.getString(value));
    });
    const readline = context.newFunction('readline', () => context.newString(lines[line++] || ''));
    context.setProp(context.global, 'readline', readline);
    context.setProp(context.global, 'append', append);
    append.dispose();
    readline.dispose();

    const setup = `(() => {
      const write = globalThis.append;
      delete globalThis.append;
      const print = (...args) => {
        let output = '';
        for (const item of args) {
          if (output.length > 32768) break;
          let value;
          try { value = typeof item === 'object' ? JSON.stringify(item) : String(item); }
          catch { value = String(item); }
          output += (output ? ' ' : '') + (value || '').slice(0, 32769);
        }
        write(output);
      };
      globalThis.print = print;
      globalThis.console = Object.freeze({log: print, info: print, warn: print, error: print, debug: print});
    })();`;
    context.unwrapResult(context.evalCode(setup, 'console.js')).dispose();
    const script = language === 'typescript'
      ? transform(source, {transforms: ['typescript'], filePath: path}).code : source;
    context.unwrapResult(context.evalCode(script, path)).dispose();
    context.unwrapResult(runtime.executePendingJobs(1000));
    if (runtime.hasPendingJob()) throw new Error('Execution exceeded the step limit.');
  } finally {
    context.dispose();
    runtime.dispose();
  }
}

self.addEventListener('message', async event => {
  const {source, language, path, stdin} = event.data;
  let output = '';
  let truncated = false;
  const print = line => {
    const text = line + '\n';
    const remainder = maxOutput - output.length;
    output += text.slice(0, remainder);
    truncated ||= text.length > remainder;
  };
  let exitCode = 0;
  let timedOut = false;
  try {
    if (language === 'redmont') {
      runRedmont(source, stdin, print);
    } else if (language === 'javascript' || language === 'typescript') {
      await runJavaScript({source, language, path, stdin}, print);
    } else {
      throw new Error('This language requires the connected runner.');
    }
  } catch (error) {
    print(String(error.message || error));
    exitCode = 1;
    timedOut = /interrupted|step limit/i.test(String(error.message));
  }
  self.postMessage({output, exitCode, timedOut, truncated});
}, {once: true});
