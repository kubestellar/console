import type { RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/cn'
import { StatusBadge } from '../ui/StatusBadge'

interface KubectlTerminalOutputProps {
  outputRef: RefObject<HTMLDivElement | null>
  output: string[]
  isDemoData?: boolean
}

/** Demo terminal output lines for offline/demo mode */
const DEMO_TERMINAL_OUTPUT: string[] = [
  '$ kubectl get pods -n llm-d',
  'NAME                            READY   STATUS    RESTARTS   AGE',
  'llm-cache-warmer-7dd68          1/1     Running   0          18m',
  'llm-inference-5f9b4             2/2     Running   0          15m',
  'llm-router-8c7d6                1/1     Running   0          20m',
  '',
  '$ kubectl get deployments -n llm-d',
  'NAME               READY   UP-TO-DATE   AVAILABLE   AGE',
  'llm-cache-warmer   1/1     1            1           18m',
  'llm-inference      2/2     2            2           15m',
  'llm-router         1/1     1            1           20m',
  '',
  'AI: Generated command from "show GPU usage":',
  'kubectl get nodes -o custom-columns=NAME:.metadata.name,GPU:.status.capacity.nvidia\\.com/gpu',
  '',
  '$ kubectl get nodes -o custom-columns=NAME:.metadata.name,GPU:.status.capacity.nvidia.com/gpu',
  'NAME           GPU',
  'gpu-node-1     4',
  'gpu-node-2     8',
  'gpu-node-3     4',
]

export function KubectlTerminalOutput({ outputRef, output, isDemoData }: KubectlTerminalOutputProps) {
  const { t } = useTranslation(['common', 'cards'])
  const displayOutput = output.length === 0 && isDemoData ? DEMO_TERMINAL_OUTPUT : output
  const showDemoHint = output.length === 0 && isDemoData
  return (
    <div
      ref={outputRef}
      className="flex-1 font-mono text-xs bg-black/30 rounded-lg p-3 overflow-y-auto mb-3 min-h-0"
    >
      {displayOutput.length === 0 ? (
        <div className="text-muted-foreground/50 whitespace-pre">
          <p>{t('cards:kubectl.terminalReady')}</p>
          <p className="mt-2">{t('cards:kubectl.examples')}</p>
          <p className="ml-4">  {t('cards:kubectl.exampleGetPods')}</p>
          <p className="ml-4">  {t('cards:kubectl.exampleGetDeployments')}</p>
          <p className="ml-4">  {t('cards:kubectl.exampleDescribePod')}</p>
          <p className="ml-4">  {t('cards:kubectl.exampleLogs')}</p>
        </div>
      ) : (
        <>
          {showDemoHint && (
            <div key="demo-badge" className="flex items-center gap-1 mb-2 text-xs text-yellow-400">
              <StatusBadge color="yellow" size="xs">{t('common:common.demo')}</StatusBadge>
              <span>{t('cards:kubectl.demoOutputHint', 'Showing demo output')}</span>
            </div>
          )}
          {displayOutput.map((line, idx) => {
            const isCommand = line.startsWith('$')
            const isError = line.startsWith('Error:')
            const isAI = line.startsWith('AI:')
            const isEmpty = line === ''
            // Show a subtle separator for empty lines between command blocks
            if (isEmpty) {
              return <div key={idx} className="h-2 border-b border-border/10 mb-2" />
            }
            return (
              <pre
                key={idx}
                className={cn(
                  'whitespace-pre-wrap wrap-break-word m-0 py-0 leading-snug',
                  isCommand && 'text-green-400 font-semibold bg-green-500/5 -mx-1 px-1 rounded mt-1 py-0.5 border-l-2 border-green-500/40',
                  isError && 'text-red-400 bg-red-500/5 -mx-1 px-1 rounded',
                  isAI && 'text-purple-400',
                  !isCommand && !isError && !isAI && 'text-foreground/90'
                )}
              >{line}</pre>
            )
          })}
        </>
      )}
    </div>
  )
}
