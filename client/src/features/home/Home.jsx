import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { MotionConfig, motion, useScroll, useSpring, useTransform } from 'motion/react'
import {
  ArrowRight,
  CalendarHeart,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Images,
  MailOpen,
  RefreshCw,
  Users,
  Wallet,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BrandMark } from '@/components/common/BrandMark'
import hero from '@/assets/organizer.png'
import { api } from '@/app/store'
import { destination, useSession } from '@/features/auth/Session'

const ease = [0.22, 1, 0.36, 1]
const viewport = { once: true, amount: 0.2 }

const features = [
  {
    icon: CalendarHeart,
    title: 'Ceremony & Event Management',
    description:
      'Organize separate bride-side and groom-side Haldi, Mehendi, Sangeet, and Wedding ceremonies with timelines, venues, and dress codes.',
  },
  {
    icon: Users,
    title: 'Family-First Guest Lists',
    description:
      'Manage family groups, plus-one limits, and an event-level matrix so guests only see the ceremonies they are invited to.',
  },
  {
    icon: MailOpen,
    title: 'Personalized Digital Invitations',
    description:
      'Share stationery-grade invitation links with optional PIN protection and WhatsApp sharing — no guest login required.',
  },
  {
    icon: ClipboardCheck,
    title: 'Simple RSVP & Catering Counts',
    description:
      'Collect event-wise attendance and dietary preferences in a calm flow designed for relatives of every age.',
  },
  {
    icon: Wallet,
    title: 'Budget & Expense Splitting',
    description:
      'Track ₹ budgets, vendor dues, and shared expenses between both families while keeping private records separate.',
  },
  {
    icon: Images,
    title: 'Shared Albums & Wedding Vault',
    description:
      'Preserve ceremony photos, guestbook wishes, vendor receipts, and Shagun records in one private archive.',
  },
]

const steps = [
  {
    number: '01.',
    title: 'Create Your Wedding',
    description:
      'Add the couple’s names, select your ceremonies, and enable only the planning modules you need — even before finalizing dates.',
    note: 'Ready in under 3 minutes',
  },
  {
    number: '02.',
    title: 'Plan Together',
    description:
      'Invite parents, siblings, and organizers with role-based permissions, shared timelines, and private family guest lists.',
    note: 'Up to 20 family organizers',
  },
  {
    number: '03.',
    title: 'Celebrate and Remember',
    description:
      'Share personalized WhatsApp invitations, collect effortless RSVPs, and preserve photos and wishes in your Wedding Vault.',
    note: 'No guest account required',
  },
]

const faqs = [
  {
    q: 'Is MakeMyMarriage free?',
    a: 'Yes. Couples and families can organize their wedding workspace, invite organizers, and coordinate planning without a subscription.',
  },
  {
    q: 'Can both families manage one wedding?',
    a: 'Yes. You can invite up to 20 organizers across both families with granular permissions and family-level privacy for guest lists, private expenses, and Shagun records.',
  },
  {
    q: 'Do guests need to create an account?',
    a: 'No. Guests simply open their personalized link to view the ceremonies they are invited to and confirm their RSVP without signing in.',
  },
  {
    q: 'Can I create a wedding without a finalized date?',
    a: 'Yes. Wedding dates and venues are completely optional during setup — you can start organizing your team and details right away.',
  },
]

const previewTabs = [
  { id: 'overview', label: 'Overview' },
  { id: 'guests', label: 'Guest Matrix' },
  { id: 'budget', label: 'Budget' },
]

export default function Home() {
  const { profile, loading } = useSession() || {}
  const { data, isFetching, isError, refetch } = api.useHealthQuery()
  const signedInTarget = profile ? destination(profile) : null
  const [activeTab, setActiveTab] = useState('overview')

  const { scrollYProgress } = useScroll()
  const progressScale = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 28,
    restDelta: 0.001,
  })

  const heroRef = useRef(null)
  const { scrollYProgress: heroScroll } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  })
  const imageY = useTransform(heroScroll, [0, 1], ['0%', '8%'])

  return (
    <MotionConfig reducedMotion="user">
      <div id="top" className="min-h-dvh bg-surface text-on-surface">
        <header className="sticky top-0 z-30 border-b border-outline-variant bg-surface">
          <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-6 px-6 lg:px-8">
            <Link to="/" className="shrink-0">
              <BrandMark />
            </Link>

            <nav aria-label="Primary" className="hidden items-center gap-8 md:flex">
              <a
                href="#top"
                className="text-sm font-semibold text-on-surface transition-colors duration-150 hover:text-primary"
              >
                Home
              </a>
              <a
                href="#features"
                className="text-sm font-semibold text-on-surface-variant transition-colors duration-150 hover:text-on-surface"
              >
                Features
              </a>
              <a
                href="#how-it-works"
                className="text-sm font-semibold text-on-surface-variant transition-colors duration-150 hover:text-on-surface"
              >
                How It Works
              </a>
              <a
                href="#faqs"
                className="text-sm font-semibold text-on-surface-variant transition-colors duration-150 hover:text-on-surface"
              >
                FAQs
              </a>
            </nav>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {!loading && signedInTarget ? (
                <>
                  <Link
                    to="/profile"
                    className="hidden min-h-11 items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-on-surface transition-colors duration-150 hover:bg-surface-container-low sm:inline-flex"
                  >
                    Profile
                  </Link>
                  <Link
                    to={signedInTarget}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-on-primary transition-colors duration-150 hover:bg-primary-hover sm:px-5"
                  >
                    Open Workspace
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="hidden min-h-11 items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold whitespace-nowrap text-on-surface transition-colors duration-150 hover:bg-surface-container-low sm:inline-flex"
                  >
                    Sign In
                  </Link>
                  <Link
                    to="/register"
                    className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-on-primary transition-colors duration-150 hover:bg-primary-hover sm:px-5"
                  >
                    Start Planning
                  </Link>
                </>
              )}
            </div>
          </div>
          <motion.div
            aria-hidden="true"
            style={{ scaleX: progressScale }}
            className="h-[2px] origin-left bg-accent"
          />
        </header>

        <main>
          <section ref={heroRef} className="mx-auto max-w-7xl px-6 py-14 lg:px-8 lg:py-24">
            <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-16">
              <div className="flex flex-col items-start gap-6 lg:col-span-6">
                <motion.span
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, ease }}
                  className="text-xs font-semibold uppercase tracking-[0.18em] text-primary"
                >
                  Indian Wedding Planning, Simplified
                </motion.span>
                <motion.h1
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.65, delay: 0.08, ease }}
                  className="text-5xl leading-[1.08] font-medium tracking-[-0.015em] text-on-surface sm:text-6xl lg:text-[64px] lg:leading-[70px]"
                >
                  Every moment,
                  <br />
                  <em className="font-normal italic text-primary">beautifully planned.</em>
                </motion.h1>
                <motion.p
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6, delay: 0.16, ease }}
                  className="max-w-lg text-base leading-[26px] text-on-surface-variant"
                >
                  Bring both families together to organize ceremonies, guest lists, personalized
                  invitations, shared budgets and wedding memories in one calm, private space.
                </motion.p>
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.55, delay: 0.24, ease }}
                  className="flex flex-wrap items-center gap-4 pt-2"
                >
                  <Link
                    to={signedInTarget || '/register'}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-primary px-7 py-3 text-sm font-semibold whitespace-nowrap text-on-primary transition-all duration-150 ease-out hover:-translate-y-0.5 hover:bg-primary-hover motion-reduce:transition-none"
                  >
                    {signedInTarget ? 'Open Workspace' : 'Start Planning'}
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                  {!signedInTarget && (
                    <Link
                      to="/login"
                      className="inline-flex min-h-12 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest px-7 py-3 text-sm font-semibold whitespace-nowrap text-on-surface transition-all duration-150 ease-out hover:-translate-y-0.5 hover:bg-surface-container-low motion-reduce:transition-none"
                    >
                      Sign In
                    </Link>
                  )}
                </motion.div>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.55, delay: 0.32, ease }}
                  className="flex w-full max-w-md flex-wrap items-center gap-x-5 gap-y-2 border-t border-outline-variant pt-4 text-xs text-on-surface-variant"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
                    <span>Free for couples &amp; families</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="size-4 text-primary" aria-hidden="true" />
                    <span>Up to 20 family organizers</span>
                  </span>
                </motion.div>
                {!signedInTarget && (
                  <p className="text-xs text-on-surface-variant">
                    Received an organizer invite link?{' '}
                    <Link
                      to="/join"
                      className="font-semibold text-primary underline underline-offset-4 hover:text-primary-hover"
                    >
                      Join a wedding
                    </Link>
                  </p>
                )}
              </div>

              <motion.div
                initial={{ opacity: 0, y: 18, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.85, delay: 0.12, ease }}
                className="relative lg:col-span-6"
              >
                <div className="relative mx-auto max-w-md lg:max-w-lg">
                  <div className="rounded-t-full rounded-b-2xl border border-accent/40 bg-surface-container-low p-2">
                    <div className="aspect-[3/4] overflow-hidden rounded-t-full rounded-b-xl">
                      <motion.img
                        style={{ y: imageY, scale: 1.08 }}
                        src={hero}
                        alt="Sunlit Indian palace courtyard wedding mandap with ivory drapery and jasmine"
                        className="size-full object-cover will-change-transform"
                      />
                    </div>
                  </div>
                  <div className="mt-4 max-w-xs rounded-xl border border-outline-variant bg-surface-container-lowest p-5 shadow-[0_6px_24px_rgba(48,45,41,0.06)] lg:absolute lg:-bottom-6 lg:-left-8 lg:mt-0">
                    <div className="mb-2 flex items-center justify-between gap-4">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                        Sample Preview
                      </span>
                      <span className="rounded bg-primary-container px-2.5 py-0.5 text-xs font-semibold text-on-primary-container tabular-nums">
                        42 Days Left
                      </span>
                    </div>
                    <p className="font-headline text-[22px] leading-tight font-semibold text-on-surface">
                      Priya &amp; Rahul
                    </p>
                    <p className="mt-0.5 text-xs text-on-surface-variant">
                      14 February 2027 · Jaipur, Rajasthan
                    </p>
                    <div className="mt-3 flex items-center justify-between border-t border-outline-variant pt-3 text-xs text-on-surface-variant tabular-nums">
                      <span>6 Ceremonies</span>
                      <span>248 Confirmed</span>
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          </section>

          <section className="border-y border-outline-variant bg-surface-container-low py-20">
            <div className="mx-auto max-w-7xl px-6 lg:px-8">
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={viewport}
                transition={{ duration: 0.6, ease }}
                className="mb-12 flex flex-col justify-between gap-6 lg:flex-row lg:items-end"
              >
                <div className="max-w-2xl">
                  <span className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
                    Two Experiences, One Platform
                  </span>
                  <h2 className="mt-2 text-3xl leading-tight font-medium tracking-tight text-on-surface sm:text-5xl">
                    Everything your wedding needs, in one place.
                  </h2>
                  <p className="mt-4 text-base text-on-surface-variant">
                    A calm organizer workspace for families paired with an effortless,
                    stationery-inspired invitation view for your guests.
                  </p>
                </div>
                <div
                  role="tablist"
                  aria-label="Workspace preview tabs"
                  className="flex items-center gap-1 self-start rounded-lg border border-outline-variant bg-surface-container-lowest p-1"
                >
                  {previewTabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`min-h-9 cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                        activeTab === tab.id
                          ? 'bg-primary text-on-primary'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={viewport}
                transition={{ duration: 0.65, ease }}
                className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12"
              >
                <div className="flex flex-col justify-between rounded-xl border border-outline-variant bg-surface-container-lowest p-6 shadow-[0_2px_12px_rgba(48,45,41,0.04)] lg:col-span-8">
                  <div>
                    <div className="mb-5 flex items-center justify-between border-b border-outline-variant pb-4">
                      <div className="flex items-center gap-3">
                        <span className="size-2.5 rounded-full bg-accent" aria-hidden="true" />
                        <span className="text-sm font-semibold text-on-surface">
                          Priya &amp; Rahul · Sample Workspace
                        </span>
                      </div>
                      <span className="rounded bg-primary-container px-2.5 py-1 text-xs font-semibold text-on-primary-container tabular-nums">
                        68% Planned
                      </span>
                    </div>

                    {activeTab === 'overview' && (
                      <div>
                        <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
                          {[
                            ['Total Guests', '350', 'text-on-surface'],
                            ['Confirmed', '248', 'text-primary'],
                            ['Ceremonies', '6', 'text-on-surface'],
                            ['Remaining', '₹4,20,000', 'text-on-surface'],
                          ].map(([label, value, tone]) => (
                            <div
                              key={label}
                              className="rounded-xl border border-outline-variant bg-surface p-4"
                            >
                              <p className="text-xs text-on-surface-variant">{label}</p>
                              <p
                                className={`mt-1 font-headline text-[28px] leading-tight font-semibold tabular-nums ${tone}`}
                              >
                                {value}
                              </p>
                            </div>
                          ))}
                        </div>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-4">
                            <div>
                              <p className="text-sm font-semibold text-on-surface">
                                Sangeet Evening
                              </p>
                              <p className="text-xs text-on-surface-variant">
                                13 Feb 2027 · Royal Courtyard
                              </p>
                            </div>
                            <span className="whitespace-nowrap rounded bg-success-container px-2.5 py-1 text-xs font-semibold text-on-success-container">
                              184 Attending
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-4">
                            <div>
                              <p className="text-sm font-semibold text-on-surface">
                                Wedding Ceremony
                              </p>
                              <p className="text-xs text-on-surface-variant">
                                14 Feb 2027 · Royal Palace
                              </p>
                            </div>
                            <span className="whitespace-nowrap rounded bg-success-container px-2.5 py-1 text-xs font-semibold text-on-success-container">
                              248 Attending
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {activeTab === 'guests' && (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left">
                          <thead>
                            <tr className="border-b border-outline-variant text-xs font-semibold uppercase text-on-surface-variant">
                              <th className="py-2.5 pr-4">Family</th>
                              <th className="px-3 py-2.5">Haldi</th>
                              <th className="px-3 py-2.5">Sangeet</th>
                              <th className="px-3 py-2.5">Wedding</th>
                              <th className="py-2.5 pl-3">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-outline-variant text-xs">
                            {[
                              ['Sharma Family (4)', 'Invited', 'Invited', 'Invited', 'Confirmed'],
                              ['Kapoor Family (3)', '—', 'Invited', 'Invited', 'Pending'],
                              ['Mehta Family (2)', '—', '—', 'Invited', 'Confirmed'],
                            ].map(([family, haldi, sangeet, wedding, status]) => (
                              <tr key={family}>
                                <td className="py-3 pr-4 font-semibold text-on-surface">
                                  {family}
                                </td>
                                <td className="px-3 py-3 text-primary">{haldi}</td>
                                <td className="px-3 py-3 text-primary">{sangeet}</td>
                                <td className="px-3 py-3 text-primary">{wedding}</td>
                                <td className="py-3 pl-3">
                                  <span
                                    className={`rounded px-2 py-0.5 text-xs font-semibold ${
                                      status === 'Confirmed'
                                        ? 'bg-success-container text-on-success-container'
                                        : 'bg-warning-container text-on-warning-container'
                                    }`}
                                  >
                                    {status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {activeTab === 'budget' && (
                      <div>
                        <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
                          {[
                            ['Total Budget', '₹15,00,000', 'text-on-surface'],
                            ['Spent', '₹10,80,000', 'text-primary'],
                            ['Remaining', '₹4,20,000', 'text-on-surface'],
                          ].map(([label, amount, tone]) => (
                            <div
                              key={label}
                              className="rounded-xl border border-outline-variant bg-surface p-3.5"
                            >
                              <p className="text-xs text-on-surface-variant">{label}</p>
                              <p
                                className={`mt-0.5 font-headline text-[22px] font-semibold tabular-nums ${tone}`}
                              >
                                {amount}
                              </p>
                            </div>
                          ))}
                        </div>
                        <div className="flex flex-col gap-3">
                          {[
                            [
                              'Venue & Hospitality',
                              '₹5,40,000 / ₹6,50,000',
                              'w-[83%]',
                              'bg-primary',
                            ],
                            ['Catering & Sweets', '₹2,80,000 / ₹4,00,000', 'w-[70%]', 'bg-primary'],
                          ].map(([name, ratio, width, barColor]) => (
                            <div key={name}>
                              <div className="mb-1 flex justify-between text-xs">
                                <span className="font-semibold text-on-surface">{name}</span>
                                <span className="text-on-surface-variant tabular-nums">
                                  {ratio}
                                </span>
                              </div>
                              <div className="h-2 w-full rounded-full bg-surface-container">
                                <div className={`h-full rounded-full ${barColor} ${width}`} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-6 flex items-center justify-between border-t border-outline-variant pt-4 text-xs text-on-surface-variant">
                    <span>Illustrative organizer workspace preview</span>
                    <Link
                      to={signedInTarget || '/login'}
                      className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                    >
                      <span>{signedInTarget ? 'Open Dashboard' : 'Sign In to Workspace'}</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-between gap-4 rounded-[20px] border border-outline-variant bg-surface-container-lowest p-6 text-center shadow-[0_2px_12px_rgba(48,45,41,0.04)] lg:col-span-4">
                  <div className="h-1 w-12 rounded-full bg-outline-variant" aria-hidden="true" />
                  <span className="text-[11px] font-semibold uppercase tracking-widest text-on-surface-variant">
                    Guest Mobile View
                  </span>
                  <div className="flex size-12 items-center justify-center rounded-full border border-accent">
                    <span className="font-headline text-xl font-semibold text-primary">
                      P&amp;R
                    </span>
                  </div>
                  <div>
                    <h3 className="font-headline text-[28px] leading-tight font-semibold text-on-surface">
                      Priya &amp; Rahul
                    </h3>
                    <p className="mt-1 text-xs text-on-surface-variant">
                      Dear Sharma Family, we would love to celebrate these moments with you.
                    </p>
                  </div>
                  <div className="w-full rounded-xl border border-outline-variant bg-surface p-3 text-left">
                    <p className="text-xs font-semibold text-on-surface">
                      Haldi · 13 Feb · 10:00 AM
                    </p>
                    <p className="text-xs text-on-surface-variant">
                      Royal Garden · Shades of Yellow
                    </p>
                  </div>
                  <Link
                    to={signedInTarget || '/register'}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary transition-colors duration-150 hover:bg-primary-hover"
                  >
                    {signedInTarget ? 'Open Workspace' : 'Start Your Own'}
                  </Link>
                </div>
              </motion.div>
            </div>
          </section>

          <section id="features" className="mx-auto max-w-7xl scroll-mt-20 px-6 py-20 lg:px-8">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={viewport}
              transition={{ duration: 0.6, ease }}
              className="mb-14 max-w-2xl"
            >
              <span className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
                Designed for Indian Celebrations
              </span>
              <h2 className="mt-2 text-3xl leading-tight font-semibold tracking-tight text-on-surface sm:text-4xl">
                Thoughtful tools for every ceremony and family role.
              </h2>
            </motion.div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {features.map(({ icon: Icon, title, description }, index) => (
                <motion.article
                  key={title}
                  initial={{ opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={viewport}
                  transition={{ duration: 0.5, delay: (index % 3) * 0.08, ease }}
                  className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_4px_16px_rgba(48,45,41,0.05)] motion-reduce:transition-none"
                >
                  <div className="flex size-10 items-center justify-center rounded-lg bg-primary-container text-on-primary-container">
                    <Icon className="size-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-1 font-sans text-lg font-semibold text-on-surface">{title}</h3>
                  <p className="text-sm leading-[22px] text-on-surface-variant">{description}</p>
                </motion.article>
              ))}
            </div>
          </section>

          <section
            id="how-it-works"
            className="scroll-mt-20 border-y border-outline-variant bg-surface-container-low py-20"
          >
            <div className="mx-auto max-w-7xl px-6 lg:px-8">
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={viewport}
                transition={{ duration: 0.6, ease }}
                className="mb-12 max-w-xl"
              >
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
                  Calm by Design
                </span>
                <h2 className="mt-2 text-3xl leading-tight font-semibold tracking-tight text-on-surface sm:text-4xl">
                  How it works
                </h2>
                <p className="mt-2 text-sm text-on-surface-variant">
                  From your first ceremony list to your post-wedding archive.
                </p>
              </motion.div>

              <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
                {steps.map((step, index) => (
                  <motion.div
                    key={step.number}
                    initial={{ opacity: 0, y: 18 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={viewport}
                    transition={{ duration: 0.55, delay: index * 0.08, ease }}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-7"
                  >
                    <div>
                      <span className="font-headline text-4xl font-semibold text-warning">
                        {step.number}
                      </span>
                      <h3 className="mt-3 font-sans text-lg font-semibold text-on-surface">
                        {step.title}
                      </h3>
                      <p className="mt-2 text-sm leading-[22px] text-on-surface-variant">
                        {step.description}
                      </p>
                    </div>
                    <p className="border-t border-outline-variant pt-3 text-xs font-medium text-primary">
                      {step.note}
                    </p>
                  </motion.div>
                ))}
              </div>
            </div>
          </section>

          <section
            id="faqs"
            className="scroll-mt-20 border-b border-outline-variant bg-surface py-20"
          >
            <div className="mx-auto max-w-3xl px-6 lg:px-8">
              <motion.h2
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={viewport}
                transition={{ duration: 0.55, ease }}
                className="mb-10 text-center text-3xl font-semibold tracking-tight text-on-surface sm:text-4xl"
              >
                Frequently Asked Questions
              </motion.h2>
              <div className="flex flex-col gap-3">
                {faqs.map((faq, i) => (
                  <details
                    key={faq.q}
                    open={i === 0}
                    className="rounded-xl border border-outline-variant bg-surface-container-lowest p-5"
                  >
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-sans text-base font-semibold text-on-surface">
                      <span>{faq.q}</span>
                      <ChevronDown
                        className="faq-chevron size-5 shrink-0 text-on-surface-variant transition-transform duration-200"
                        aria-hidden="true"
                      />
                    </summary>
                    <p className="mt-3 text-sm leading-[22px] text-on-surface-variant">{faq.a}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>

          <section className="mx-auto max-w-7xl px-6 py-20 lg:px-8">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={viewport}
              transition={{ duration: 0.65, ease }}
              className="flex flex-col items-center gap-6 rounded-[20px] border border-accent/40 bg-surface-container-low px-6 py-16 text-center"
            >
              <div className="flex size-12 items-center justify-center rounded-full border border-accent bg-surface-container-lowest">
                <BrandMark size={28} showWordmark={false} />
              </div>
              <h2 className="max-w-2xl text-4xl leading-tight font-medium tracking-tight text-on-surface sm:text-5xl">
                Let’s plan something <em className="font-normal italic text-primary">beautiful.</em>
              </h2>
              <p className="max-w-xl text-base leading-[26px] text-on-surface-variant">
                Begin with your ceremonies, invite your family, and keep every detail calm from the
                first invitation to the final album.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <Link
                  to={signedInTarget || '/register'}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-primary px-8 py-3 text-sm font-semibold whitespace-nowrap text-on-primary transition-colors duration-150 hover:bg-primary-hover"
                >
                  {signedInTarget ? 'Open Workspace' : 'Create Your Wedding'}
                </Link>
                {!signedInTarget && (
                  <Link
                    to="/login"
                    className="inline-flex min-h-12 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest px-7 py-3 text-sm font-semibold whitespace-nowrap text-on-surface transition-colors duration-150 hover:bg-surface"
                  >
                    Sign In
                  </Link>
                )}
              </div>
            </motion.div>
          </section>
        </main>

        <footer className="border-t border-outline-variant bg-surface-container-low">
          <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-6 py-12 lg:flex-row lg:items-center lg:px-8">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
              <BrandMark size={26} />
              <span className="text-xs text-on-surface-variant">
                · Thoughtful wedding planning for Indian families
              </span>
            </div>

            <nav aria-label="Footer" className="flex flex-wrap items-center gap-6 text-xs">
              <a href="#features" className="text-on-surface-variant hover:text-on-surface">
                Features
              </a>
              <a href="#how-it-works" className="text-on-surface-variant hover:text-on-surface">
                How It Works
              </a>
              <a href="#faqs" className="text-on-surface-variant hover:text-on-surface">
                FAQs
              </a>
              <Link to="/login" className="text-on-surface-variant hover:text-on-surface">
                Sign In
              </Link>
              <Link to="/join" className="text-on-surface-variant hover:text-on-surface">
                Join Wedding
              </Link>
            </nav>

            <div className="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant">
              <span role="status" className="inline-flex items-center gap-1.5">
                <span
                  className={`size-2 rounded-full ${
                    isFetching
                      ? 'bg-accent'
                      : isError || data?.data?.status !== 'ok'
                        ? 'bg-error'
                        : 'bg-primary'
                  }`}
                  aria-hidden="true"
                />
                {isFetching
                  ? 'Checking API…'
                  : isError || data?.data?.status !== 'ok'
                    ? 'API unavailable'
                    : 'Express API connected'}
              </span>
              <Button
                disabled={isFetching}
                onClick={() => refetch()}
                className="min-h-8 border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-xs font-semibold text-on-surface hover:bg-surface"
              >
                <RefreshCw size={12} aria-hidden="true" /> Check again
              </Button>
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  )
}
