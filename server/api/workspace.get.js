import { owner, loadWorkspace } from '../utils/workspace.js'

export default defineEventHandler(event => {
  owner(event)
  setHeader(event, 'Cache-Control', 'no-store')
  return loadWorkspace()
})
