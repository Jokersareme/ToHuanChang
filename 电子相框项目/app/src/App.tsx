import { Routes, Route } from 'react-router'
import { Toaster } from '@/components/ui/sonner'
import Home from './pages/Home'
import Display from './pages/Display'
import UploadPage from './pages/UploadPage'

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/display" element={<Display />} />
        <Route path="/upload" element={<UploadPage />} />
      </Routes>
      <Toaster position="top-center" richColors closeButton />
    </>
  )
}
