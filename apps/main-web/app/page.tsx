import type { Metadata } from 'next'

import { Navbar } from '@/components/landing/navbar'
import {
  CtaSection,
  Faq,
  Features,
  Footer,
  Hero,
  HowItWorks,
  Integrations,
  Pricing,
  Problem,
  Stats,
  Testimonials,
} from '@/components/landing/sections'
import { pageMeta } from '@/lib/constants/meta'

export const metadata: Metadata = pageMeta({ path: '/' })

export const revalidate = 600

export default function Home() {
  return (
    <>
      <Navbar />
      <main>
        <Hero />
        <Problem />
        <Features />
        <HowItWorks />
        <Integrations />
        <Stats />
        <Testimonials />
        <Pricing />
        <Faq />
        <CtaSection />
      </main>
      <Footer />
    </>
  )
}
