import { describe, expect, it } from 'vitest'
import { deploymentNameFromPodName } from './podName'

describe('deploymentNameFromPodName', () => {
  it.each([
    ['api-7d4c5b9f4-x2k9p', 'api'],
    ['my-cool-service-66b6c48dd5-xz9k2', 'my-cool-service'],
  ])('takes the ReplicaSet hash and pod suffix off %s', (podName, deployment) => {
    expect(deploymentNameFromPodName(podName)).toBe(deployment)
  })

  it.each([
    'node-exporter-x7k2p', // DaemonSet pod, was read as "node"
    'kube-proxy-x7k2p', // DaemonSet pod, was read as "kube"
    'web-cache-redis', // plain name, was read as "web"
    'postgres-0',
    'nginx',
    '',
    'api-7d4c5b9f4-x2k', // suffix too short
    'api-7D4C5B9F4-x2k9p',
  ])('leaves %s alone', podName => {
    expect(deploymentNameFromPodName(podName)).toBe(podName)
  })
})
