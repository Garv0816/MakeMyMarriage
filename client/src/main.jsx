import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { Provider } from 'react-redux'
import { store } from './app/store'
import Home from './features/home/Home'
import './styles.css'

createRoot(document.getElementById('root')).render(
  <StrictMode><Provider store={store}><BrowserRouter>
    <Routes><Route path="/" element={<Home />} /><Route path="*" element={<a href="/">Return home</a>} /></Routes>
  </BrowserRouter></Provider></StrictMode>
)
