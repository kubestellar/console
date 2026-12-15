/**
 * Cypher query editor for QueryConfigModal.
 *
 * Statically imports the CodeMirror language machinery (StreamLanguage, the
 * cypher legacy mode and the one-dark theme) so those heavyweight modules stay
 * in the cards-drasi-editor chunk instead of bloating cards-drasi-config.
 * DrasiConfigModals renders this component via safeLazy, so it — and the
 * editor chunk it pulls in — only loads when the query modal's editor is
 * actually shown (issue #25883).
 */
import { StreamLanguage } from '@codemirror/language'
import { cypher } from '@codemirror/legacy-modes/mode/cypher'
import { oneDark } from '@codemirror/theme-one-dark'
import { LazyCodeMirror } from './LazyCodeMirror'
import { CODEMIRROR_EDITOR_HEIGHT_PX } from './DrasiConstants'

/** Cypher StreamLanguage extension, defined once per module (issue #25883). */
const CYPHER_EXTENSION = StreamLanguage.define(cypher)

export interface DrasiQueryEditorProps {
  value: string
  onChange: (value: string) => void
  placeholder: string
}

export function DrasiQueryEditor({ value, onChange, placeholder }: DrasiQueryEditorProps) {
  return (
    <LazyCodeMirror
      value={value}
      onChange={onChange}
      theme={oneDark}
      extensions={[CYPHER_EXTENSION]}
      height={CODEMIRROR_EDITOR_HEIGHT_PX}
      basicSetup={{
        lineNumbers: true,
        highlightActiveLine: true,
        foldGutter: false,
        autocompletion: false,
      }}
      placeholder={placeholder}
    />
  )
}
