import {
  AppWindow,
  ArrowRightLeft,
  AtSign,
  Bug,
  Camera,
  ClipboardList,
  Clock,
  Cpu,
  CreditCard,
  Database,
  FileText,
  Folder,
  Gavel,
  Globe,
  IndianRupee,
  KeyRound,
  Landmark,
  Link2,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Mic,
  Network,
  Server,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  User,
  UserCheck,
  Video,
} from "lucide-react";
import type { NetworkNodeCategory } from "../../services/networkGraphBuilder";

interface NetworkNodeIconProps {
  category: NetworkNodeCategory;
  size?: number;
  color?: string;
  imageUrl?: string | null;
  label?: string;
}

/**
 * High-contrast visual icon & thumbnail renderer for every Network Graph node.
 * Uses real captured images when available (Website Capture / Image evidence),
 * bold custom SVG badges (PDF, UPI, Central Shield), and crisp filled-stroke
 * Lucide emblems so every node communicates its meaning at a glance.
 */
export function NetworkNodeIcon({
  category,
  size = 24,
  color = "#f8fafc",
  imageUrl,
  label = "",
}: NetworkNodeIconProps) {
  // Show real image thumbnail on capture / image evidence nodes when available
  if (imageUrl && (category === "capture" || category === "image")) {
    return (
      <img
        src={imageUrl}
        alt={label || category}
        className="ng-node-thumb-img"
        draggable={false}
      />
    );
  }

  // Distinct high-visibility custom badge for PDF evidence
  if (category === "pdf" || label.toLowerCase().endsWith(".pdf")) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M7 3h12l7 7v19a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"
          fill="#dc2626"
          fillOpacity="0.28"
          stroke="#f87171"
          strokeWidth="2"
        />
        <path d="M19 3v7h7" stroke="#f87171" strokeWidth="2" />
        <rect x="6" y="16" width="20" height="10" rx="2" fill="#dc2626" />
        <text
          x="16"
          y="23.5"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="7.5"
          fontWeight="800"
          fontFamily="system-ui, sans-serif"
        >
          PDF
        </text>
      </svg>
    );
  }

  // Distinct vivid UPI / Rupee payment emblem
  if (category === "upi") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="16"
          cy="16"
          r="13"
          fill="#f43f5e"
          fillOpacity="0.25"
          stroke="#fb7185"
          strokeWidth="2.2"
        />
        <IndianRupee
          x="7"
          y="7"
          width="18"
          height="18"
          color="#ffe4e6"
          strokeWidth={2.5}
        />
      </svg>
    );
  }

  // Distinct Police Badge emblem for Officer nodes
  if (category === "officer") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M16 3 27 7.5v8.2C27 22.8 22.1 27.6 16 29.5 9.9 27.6 5 22.8 5 15.7V7.5L16 3Z"
          fill="#2563eb"
          fillOpacity="0.32"
          stroke="#60a5fa"
          strokeWidth="2"
        />
        <path
          d="m16 9.5 1.85 3.75 4.15.6-3 2.92.71 4.13L16 18.95l-3.71 1.95.71-4.13-3-2.92 4.15-.6L16 9.5Z"
          fill="#fde047"
        />
      </svg>
    );
  }

  const props = {
    size,
    color,
    strokeWidth: 2.35,
    "aria-hidden": true as const,
  };

  switch (category) {
    case "central-case":
      return <ShieldAlert {...props} color="#fecaca" />;
    case "suspect":
      return <User {...props} />;
    case "victim":
      return <UserCheck {...props} />;
    case "image":
      return <Camera {...props} />;
    case "video":
      return <Video {...props} />;
    case "audio":
      return <Mic {...props} />;
    case "auth":
      return <Lock {...props} />;
    case "credentials":
      return <KeyRound {...props} />;
    case "bank":
      return <Landmark {...props} />;
    case "payment":
    case "card":
      return <CreditCard {...props} />;
    case "ip":
      return <Server {...props} />;
    case "shared-ip":
      return <Network {...props} />;
    case "hosting":
    case "ns":
    case "shared-ns":
      return <Database {...props} />;
    case "domain":
    case "related":
      return <Globe {...props} />;
    case "redirect":
      return <ArrowRightLeft {...props} />;
    case "url-redirect":
      return <Link2 {...props} />;
    case "tls":
      return <ShieldCheck {...props} />;
    case "malware":
      return <Bug {...props} />;
    case "social":
      return <AtSign {...props} />;
    case "messaging":
      return <MessageCircle {...props} />;
    case "email":
      return <Mail {...props} />;
    case "phone":
      return <Smartphone {...props} />;
    case "sim":
      return <Cpu {...props} />;
    case "location":
      return <MapPin {...props} />;
    case "legal":
      return <Gavel {...props} />;
    case "report":
      return <ClipboardList {...props} />;
    case "timeline":
      return <Clock {...props} />;
    case "capture":
      return <AppWindow {...props} />;
    case "case":
      return <Folder {...props} />;
    case "evidence-doc":
    default:
      return <FileText {...props} />;
  }
}
