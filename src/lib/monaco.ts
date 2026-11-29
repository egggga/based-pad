import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor/editor/editor.api';
import type * as MonacoNamespace from 'monaco-editor';
import type { AppTheme } from '../types';

// Только Python и нужные редакторские фичи — без десятков неиспользуемых языков.
import 'monaco-editor/languages/definitions/python/register.js';
import 'monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js';
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard.js';
import 'monaco-editor/editor/contrib/comment/browser/comment.js';
import 'monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js';
import 'monaco-editor/editor/contrib/find/browser/findController.js';
import 'monaco-editor/editor/contrib/folding/browser/folding.js';
import 'monaco-editor/editor/contrib/fontZoom/browser/fontZoom.js';
import 'monaco-editor/editor/contrib/hover/browser/hoverContribution.js';
import 'monaco-editor/editor/contrib/indentation/browser/indentation.js';
import 'monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js';
import 'monaco-editor/editor/contrib/multicursor/browser/multicursor.js';
import 'monaco-editor/editor/contrib/parameterHints/browser/parameterHints.js';
import 'monaco-editor/editor/contrib/smartSelect/browser/smartSelect.js';
import 'monaco-editor/editor/contrib/snippet/browser/snippetController2.js';
import 'monaco-editor/editor/contrib/suggest/browser/suggestController.js';
import 'monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter.js';
import 'monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js';
import 'monaco-editor/editor/browser/coreCommands.js';
import 'monaco-editor/editor/contrib/caretOperations/browser/caretOperations.js';
import 'monaco-editor/editor/contrib/dropOrPasteInto/browser/copyPasteContribution.js';
import '../../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.css';
import '../../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon-modifiers.css';
import editorWorker from 'monaco-editor/editor/editor.worker?worker';

declare global {
  interface Window {
    MonacoEnvironment?: {
      getWorker: (moduleId: string, label: string) => Worker;
    };
  }
}

window.MonacoEnvironment = {
  getWorker(): Worker {
    return new editorWorker();
  },
};

// Локальный Monaco вместо CDN — редактор работает без интернета.
loader.config({ monaco: monaco as unknown as typeof MonacoNamespace });

// Темы редактора синхронизированы с палитрой приложения.
monaco.editor.defineTheme('based-pad-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '8b949e', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'ff7b72' },
    { token: 'string', foreground: 'a5d6ff' },
    { token: 'number', foreground: '79c0ff' },
    { token: 'type', foreground: '7ee787' },
    { token: 'delimiter', foreground: 'c9d1d9' },
  ],
  colors: {
    'editor.background': '#161b22',
    'editor.foreground': '#e6edf3',
    'editor.lineHighlightBackground': '#1c2333',
    'editorLineNumber.foreground': '#484f58',
    'editorLineNumber.activeForeground': '#8b949e',
    'editorCursor.foreground': '#58a6ff',
    'editor.selectionBackground': '#264f78',
    'editor.inactiveSelectionBackground': '#264f7844',
    'editorIndentGuide.background1': '#30363d',
    'editorGutter.background': '#161b22',
    'scrollbarSlider.background': '#30363d88',
    'scrollbarSlider.hoverBackground': '#484f58aa',
    'editorWidget.background': '#1c2333',
    'editorWidget.border': '#30363d',
    'editorSuggestWidget.background': '#1c2333',
    'editorSuggestWidget.border': '#30363d',
    'editorHoverWidget.background': '#1c2333',
  },
});

monaco.editor.defineTheme('based-pad-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6a737d', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'cf222e' },
    { token: 'string', foreground: '0a3069' },
    { token: 'number', foreground: '0550ae' },
    { token: 'type', foreground: '116329' },
  ],
  colors: {
    'editor.background': '#ffffff',
    'editor.foreground': '#1f2328',
    'editor.lineHighlightBackground': '#f0f2f5',
    'editorLineNumber.foreground': '#b0b6be',
    'editorLineNumber.activeForeground': '#656d76',
    'editorCursor.foreground': '#0969da',
    'editor.selectionBackground': '#b6d7ff',
    'editorGutter.background': '#ffffff',
    'editorWidget.background': '#ffffff',
    'editorWidget.border': '#d0d7de',
  },
});

monaco.editor.defineTheme('based-pad-egggga', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '7e8fa3', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'ff4fd8' },
    { token: 'string', foreground: '39ffe3' },
    { token: 'number', foreground: '7dff5c' },
    { token: 'type', foreground: '00e5ff' },
    { token: 'delimiter', foreground: 'f7ecff' },
  ],
  colors: {
    'editor.background': '#0b0d12',
    'editor.foreground': '#eaf7ff',
    'editor.lineHighlightBackground': '#151a24',
    'editorLineNumber.foreground': '#5c6b7c',
    'editorLineNumber.activeForeground': '#00e5ff',
    'editorCursor.foreground': '#00e5ff',
    'editor.selectionBackground': '#00e5ff33',
    'editor.inactiveSelectionBackground': '#00e5ff22',
    'editorIndentGuide.background1': '#23303d',
    'editorGutter.background': '#0b0d12',
    'scrollbarSlider.background': '#23303d88',
    'scrollbarSlider.hoverBackground': '#ff4fd855',
    'editorWidget.background': '#141821',
    'editorWidget.border': '#23303d',
    'editorSuggestWidget.background': '#141821',
    'editorSuggestWidget.border': '#00e5ff66',
    'editorHoverWidget.background': '#141821',
  },
});

export const monacoTheme = (theme: AppTheme) =>
  theme === 'light'
    ? 'based-pad-light'
    : theme === 'egggga'
      ? 'based-pad-egggga'
      : 'based-pad-dark';
