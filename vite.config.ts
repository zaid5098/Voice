import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

function isPublicKey(key: string) {
  if (key.startsWith('sb_publishable_')) return true
  try {
    const parts = key.split('.')
    return parts.length === 3 && JSON.parse(Buffer.from(parts[1], 'base64url').toString()).role === 'anon'
  } catch {
    return false
  }
}

export default defineConfig(({ mode }) => {
  const { VITE_SUPABASE_PUBLISHABLE_KEY: key } = loadEnv(mode, process.cwd(), 'VITE_')
  if (key && !isPublicKey(key)) {
    throw new Error('Use a Supabase publishable or anon key for the frontend.')
  }
  return { plugins: [react(), tailwind()] }
})
