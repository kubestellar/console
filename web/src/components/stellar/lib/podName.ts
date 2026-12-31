/** Letters and digits Kubernetes uses in generated names. It leaves out vowels and
 *  look-alikes, so "exporter" or "proxy" is part of the name, not a hash. */
const GENERATED = 'bcdfghjklmnpqrstvwxz2456789'
const DEPLOYMENT_POD_SUFFIX = new RegExp(`-[${GENERATED}]{6,10}-[${GENERATED}]{5}$`)

/** Deployment a pod belongs to: "api-server-7d4c5b9f4-x2k9p" gives "api-server".
 *  Any other name is returned unchanged, so a DaemonSet pod is never taken for a
 *  Deployment. Keep in step with deploymentNameFromPodName in
 *  pkg/api/handlers/stellar: solves are matched on the name both sides derive. */
export function deploymentNameFromPodName(podName: string): string {
  return podName.replace(DEPLOYMENT_POD_SUFFIX, '')
}
