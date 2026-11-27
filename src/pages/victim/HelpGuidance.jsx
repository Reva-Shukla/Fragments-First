import VictimLayout from '../../components/victim/VictimLayout';
import { 
  HeartHandshake, 
  Inbox, 
  Brain, 
  ShieldAlert, 
  PhoneCall,
  Sparkles,
  ShieldCheck
} from 'lucide-react';

const SECTIONS = [
  {
    title: 'How Fragments First Works',
    icon: Sparkles,
    color: '#C5A77B',
    items: [
      'Describe health concerns, symptoms, care, or experiences in your own words. Fragments, incomplete notes, approximate times, and uncertainty are welcome.',
      'Drafts can be updated before submission. Submitted narratives remain separate from AI-assisted reconstructions.',
      'Drafts are excluded from assigned-professional sharing. Platform administrators may have broader system access.',
      'Assigned-professional access to submitted narratives depends on active consent, its sharing scope, and an assignment. Review these settings before submitting.',
      'You can pause and return when you feel ready.',
    ],
  },
  {
    title: 'What Happens After You Submit',
    icon: Inbox,
    color: '#294D6B',
    items: [
      'Your submitted narrative is associated with a health history in your account.',
      'Assigned professionals may access submitted narratives when active consent and an assignment are in place. The consent scope determines which records are available.',
      'An AI-assisted reconstruction may be available alongside the original narrative. Review it for errors, omissions, and uncertainty.',
      'Patient approval records your review; it is not clinical verification.',
      'Use the available review or correction options if you want changes to a reconstruction.',
      'Take time to review whenever you feel comfortable.',
    ],
  },
  {
    title: 'What AI Does',
    icon: Brain,
    color: '#C5A77B',
    items: [
      'AI may organize patient-provided details into a readable narrative.',
      'Generated text can contain errors or omissions. Compare it with your original wording and correct anything that does not reflect your account.',
      'Uncertain or missing information should remain uncertain; do not treat generated wording as confirmed.',
      'AI-assisted text is not a diagnosis, clinical assessment, or treatment recommendation.',
    ],
  },
  {
    title: 'What AI Does NOT Do',
    icon: ShieldAlert,
    color: '#9B2C2C',
    items: [
      'The platform is not a substitute for clinical assessment, diagnosis, triage, or treatment advice.',
      'A patient-approved reconstruction is not a clinically verified record.',
      'A reconstruction may be shared under the health history consent scope; an all-submitted scope can allow access before patient approval.',
    ],
  },
  {
    title: 'Getting Human Assistance & Emergency Care',
    icon: HeartHandshake,
    color: '#1E6B52',
    items: [
      'If you need human support, consider reaching out to a care coordinator, patient advocate, or someone you trust.',
      'Fragments First is a documentation and navigation tool — not a substitute for emergency medical care or psychological crisis intervention.',
      'In a medical or life-threatening emergency, call 911 (or your local emergency services) immediately.',
      'National Crisis Lifeline: Dial or text 988 for free, confidential mental health and emotional support 24/7.',
    ],
  },
];

export default function HelpGuidance() {
  return (
    <VictimLayout>
      <div className="page-header">
        <h1 className="page-header-title">Help &amp; Guidance</h1>
        <p className="page-header-subtitle">
          Information about platform behavior, sharing controls, and the limits of AI-assisted documentation.
        </p>
      </div>

      <div className="notice notice-cerulean shadow-xs mb-8">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#294D6B] shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <strong className="text-[#172D46] font-semibold text-sm">Your sharing settings matter.</strong>
            <p className="text-[#5E7A91] mt-0.5 mb-0">
              Review the consent scope for each health history. Assigned-professional access requires active consent and an assignment; platform administrators may have broader access. There is no time limit or penalty for pausing.
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-5">
        {SECTIONS.map((s) => {
          const Icon = s.icon;
          return (
            <div key={s.title} className="card hover:border-[#C5A77B]/80 transition-all">
              <div className="flex items-center gap-3 mb-3">
                <div 
                  className="w-9 h-9 rounded-xl flex items-center justify-center border shadow-2xs"
                  style={{
                    backgroundColor: `${s.color}15`,
                    borderColor: `${s.color}40`,
                    color: s.color
                  }}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <h2 className="font-serif-clean text-base font-bold text-[#172D46] mb-0">
                  {s.title}
                </h2>
              </div>
              <ul className="info-list text-xs space-y-2">
                {s.items.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {/* Emergency Notice Card */}
      <div className="card mt-6 bg-[#FDF0EE] border-[#E8B4B4] shadow-xs">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-8 h-8 rounded-lg bg-white/80 border border-[#E8B4B4] flex items-center justify-center text-[#9B2C2C]">
            <PhoneCall className="w-4 h-4" />
          </div>
          <h2 className="font-serif-clean text-base font-bold text-[#9B2C2C] mb-0">
            Immediate Crisis &amp; Emergency Notice
          </h2>
        </div>
        <p className="text-xs text-[#9B2C2C] font-semibold leading-relaxed mb-1">
          If you or someone else is in immediate danger, please do not use this documentation portal — contact emergency services (911, 999, 112, or local authorities) immediately.
        </p>
        <p className="text-[11px] text-[#5E7A91] mb-0">
          Fragments First supports patient-history documentation and communication. It does not monitor live emergencies or dispatch emergency responders.
        </p>
      </div>
    </VictimLayout>
  );
}
