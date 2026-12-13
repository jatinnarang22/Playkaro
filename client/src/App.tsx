import { Link, Route, Routes } from 'react-router-dom';
import Home from './pages/Home';
import Room from './pages/Room';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/room/:roomId" element={<Room />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function NotFound() {
  return (
    <main className="home">
      <div className="card">
        <h1>Ye page nahi mila</h1>
        <Link className="primary" to="/">Home par jao</Link>
      </div>
    </main>
  );
}
