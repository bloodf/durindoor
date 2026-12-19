import Navigation from "./components/Navigation";
import HeroSection from "./components/HeroSection";
import HowItWorks from "./components/HowItWorks";
import Features from "./components/Features";
import GetStarted from "./components/GetStarted";
import Footer from "./components/Footer";

export default function LandingPage() {
  return (
    <div id="top" className="min-h-screen bg-dd-bg font-sans text-dd-text antialiased">
      <Navigation />
      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <HeroSection />
        <GetStarted />
        <HowItWorks />
        <Features />
      </main>
      <Footer />
    </div>
  );
}
