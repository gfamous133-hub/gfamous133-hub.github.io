import axios from "axios";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";

import Header from "../components/Header";
import SignIn from "../components/SignIn";
import { useAuth } from "../hooks/useAuth";
import { axiosClient } from "../lib/axiosClient";
import { useLanguage } from "../contexts/LanguageContext";

interface MineralListing {
  _id?: string;
  id?: string;
  mineralType: string;
  description: string;
  location: string;
  latitude?: number;
  longitude?: number;
  weight: number;
  weightUnit: string;
  price: number;
  currency: string;
  askingPrice?: number;
  askingCurrency?: string;
  gcvUsdPerPi?: number;
  contact?: string;
  phone?: string;
  whatsapp?: string;
  imageUrls?: string[];
  sellerName?: string;
  sellerUid?: string;
  sellerOnline?: boolean;
  sellerLastSeenAt?: string | Date | null;
  sellerVerificationStatus?: "unverified" | "verified";
  createdAt?: string;
}

interface ListingForm {
  mineralType: string;
  description: string;
  location: string;
  weight: string;
  weightUnit: string;
  price: string;
  currency: string;
  phone: string;
  whatsapp: string;
}

interface CloudinarySignature {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  folder: string;
  signature: string;
}

interface PiRates { rates: Record<string, number>; gcvUsdPerPi: number; updatedAt: string; stale?: boolean; }
interface GoldMarketPrice { priceUsdPerOunce: number; priceUsdPerGram: number; updatedAt: string; source: string; stale?: boolean; }

interface ListingFilters {
  mineralType: string;
  location: string;
  minWeight: string;
  minWeightUnit: string;
  maxWeight: string;
  maxWeightUnit: string;
  minPrice: string;
  maxPrice: string;
  currency: string;
}

const initialForm: ListingForm = {
  mineralType: "",
  description: "",
  location: "",
  weight: "",
  weightUnit: "kg",
  price: "",
  currency: "TZS",
  phone: "",
  whatsapp: "",
};

const initialFilters: ListingFilters = {
  mineralType: "",
  location: "",
  minWeight: "",
  minWeightUnit: "g",
  maxWeight: "",
  maxWeightUnit: "g",
  minPrice: "",
  maxPrice: "",
  currency: "PI",
};

const MAX_IMAGES = 5;
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const allowedImageTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

// Chaguo za madini zinazotumika kwenye utafutaji na fomu ya tangazo.
const MINERAL_OPTIONS = [
  { value: "Gold", label: "Gold / Dhahabu" },
  { value: "Silver", label: "Silver / Fedha" },
  { value: "Copper", label: "Copper / Shaba" },
  { value: "Diamond", label: "Diamond / Almasi" },
  { value: "Tanzanite", label: "Tanzanite" },
  { value: "Sapphire", label: "Sapphire / Yakuti samawi" },
  { value: "Ruby", label: "Ruby / Yakuti nyekundu" },
  { value: "Emerald", label: "Emerald / Zumaridi" },
  { value: "Tourmaline", label: "Tourmaline" },
  { value: "Garnet", label: "Garnet" },
  { value: "Quartz", label: "Quartz / Jiwe la quartz" },
  { value: "Graphite", label: "Graphite" },
  { value: "Tin", label: "Tin / Bati" },
  { value: "Iron", label: "Iron / Chuma" },
  { value: "Nickel", label: "Nickel" },
  { value: "Cobalt", label: "Cobalt" },
  { value: "Lithium", label: "Lithium" },
  { value: "Gypsum", label: "Gypsum / Jasiwe" },
  { value: "Other", label: "Other / Madini mengine" },
];

const pageStyle = {
  maxWidth: "1100px",
  margin: "0 auto",
  padding: "20px",
  fontFamily: "Arial, sans-serif",
  color: "#17243b",
} as const;

const cardStyle = {
  background: "#ffffff",
  border: "1px solid #d8aa35",
  borderRadius: "12px",
  padding: "18px",
  marginBottom: "18px",
} as const;

const inputStyle = {
  width: "100%",
  padding: "12px",
  marginTop: "6px",
  marginBottom: "14px",
  border: "1px solid #d8aa35",
  borderRadius: "7px",
  boxSizing: "border-box" as const,
  fontSize: "15px",
};

const buttonStyle = {
  background: "#10213b",
  color: "white",
  border: "none",
  borderRadius: "7px",
  padding: "12px 18px",
  cursor: "pointer",
  fontWeight: "bold" as const,
};

const formatEquivalent = (amount: number, currency: string) => { try { return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: currency === "TZS" || currency === "UGX" ? 0 : 2 }).format(amount); } catch { return `${amount.toLocaleString()} ${currency}`; } };

const weightInGrams = (weight: number, unit: string): number => {
  return unit.toLowerCase() === "kg" ? weight * 1000 : weight;
};

const Shop = () => {
  const { t, language } = useLanguage();
  const {
    user,
    isAuthenticated,
    showSignIn,
    signIn,
    signOut,
    closeSignIn,
    requireAuth,
    isLoading: isAuthLoading,
  } = useAuth();

  const [listings, setListings] = useState<MineralListing[]>([]);
  const [piRates, setPiRates] = useState<PiRates | null>(null);
  const [goldMarketPrice, setGoldMarketPrice] = useState<GoldMarketPrice | null>(null);
  const [form, setForm] = useState<ListingForm>(initialForm);
  const [filters, setFilters] = useState<ListingFilters>(initialFilters);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [formGpsPosition, setFormGpsPosition] = useState<{ latitude: number; longitude: number } | null>(null);
  const [searchGpsPosition, setSearchGpsPosition] = useState<{ latitude: number; longitude: number } | null>(null);
  const [gpsRadiusKm, setGpsRadiusKm] = useState("100");
  const [isLocating, setIsLocating] = useState(false);
  const [gpsMessage, setGpsMessage] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isLoadingListings, setIsLoadingListings] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [creatingOrderId, setCreatingOrderId] = useState("");
  const [inspectionTargetId, setInspectionTargetId] = useState("");
  const [inspectionReason, setInspectionReason] = useState("");
  const [reportTargetId, setReportTargetId] = useState("");
  const [reportReason, setReportReason] = useState("");
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [searchTerm, setSearchTerm] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "price-low" | "price-high" | "weight-high">("newest");
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("gfamous-mineral-favorites") || "[]"); }
    catch { return []; }
  });
  const [selectedListing, setSelectedListing] = useState<MineralListing | null>(null);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);

  useEffect(() => {
    try { localStorage.setItem("gfamous-mineral-favorites", JSON.stringify(favoriteIds)); }
    catch (storageError) { console.warn("Could not save favorite listings:", storageError); }
  }, [favoriteIds]);

  const getListingId = (listing: MineralListing) => listing._id || listing.id || "";
  const toggleFavorite = (listing: MineralListing) => {
    const id = getListingId(listing);
    if (!id) return;
    setFavoriteIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };
  const shareListing = async (listing: MineralListing) => {
    const id = getListingId(listing);
    const url = id ? `${window.location.origin}${import.meta.env.BASE_URL}?listing=${encodeURIComponent(id)}#mineral-listings` : window.location.href;
    const shareData = {
      title: `GFAMOUS Mineral Market - ${listing.mineralType}`,
      text: `${listing.mineralType} · ${listing.weight} ${listing.weightUnit} · ${listing.price} π · ${listing.location}`,
      url,
    };
    try {
      if (navigator.share) await navigator.share(shareData);
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareData.text}\n${url}`);
        window.alert(language === "sw" ? "Kiungo cha tangazo kimenakiliwa." : "Listing link copied.");
      } else {
        window.prompt(language === "sw" ? "Nakili kiungo hiki:" : "Copy this listing link:", url);
      }
    } catch (shareError) {
      if (shareError instanceof Error && shareError.name !== "AbortError") {
        window.alert(language === "sw" ? "Imeshindikana kushare tangazo. Jaribu tena." : "Could not share this listing. Please try again.");
      }
    }
  };

  const fetchListings = useCallback(async () => {
    setIsLoadingListings(true);
    setError("");

    try {
      const response = await axiosClient.get("/mineral-listings/approved");

      setListings(
        Array.isArray(response.data?.listings)
          ? response.data.listings
          : []
      );
    } catch (err) {
      console.error("Error loading mineral listings:", err);
      setError(t("approvedLoadFailed"));
    } finally {
      setIsLoadingListings(false);
    }
  }, [t]);

  useEffect(() => {
    void fetchListings();
    const loadRates = () => axiosClient.get("/marketplace-payments/rates").then((response) => setPiRates(response.data)).catch(() => setPiRates(null));
    const loadGold = () => axiosClient.get("/marketplace-payments/gold-market-price").then((response) => setGoldMarketPrice(response.data)).catch(() => setGoldMarketPrice(null));
    void loadRates(); void loadGold();
    const timer = window.setInterval(() => { void loadRates(); void loadGold(); }, 60000);
    return () => window.clearInterval(timer);
  }, [fetchListings]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const sendHeartbeat = () => {
      void axiosClient.post("/marketplace-presence/heartbeat").catch((heartbeatError) => {
        console.warn("Marketplace presence heartbeat failed:", heartbeatError);
      });
    };
    sendHeartbeat();
    const heartbeatTimer = window.setInterval(sendHeartbeat, 30000);
    return () => window.clearInterval(heartbeatTimer);
  }, [isAuthenticated]);

  const requestDeviceLocation = (
    onSuccess: (position: { latitude: number; longitude: number }) => void,
    fillListingLocation = false
  ) => {
    setGpsMessage("");
    if (!navigator.geolocation) {
      setGpsMessage("GPS haipatikani kwenye kifaa au kivinjari hiki.");
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const coordinates = {
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        };
        onSuccess(coordinates);

        if (fillListingLocation) {
          try {
            const response = await fetch(
              `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${coordinates.latitude}&longitude=${coordinates.longitude}&localityLanguage=sw`
            );
            if (!response.ok) throw new Error("Reverse geocoding failed");
            const place = await response.json();
            const locality = place.locality || place.city || "";
            const areaName = [
              locality || place.principalSubdivision,
              place.principalSubdivision && place.principalSubdivision !== locality ? place.principalSubdivision : "",
              place.countryName,
            ].filter(Boolean).join(", ");

            if (areaName) {
              setForm((previous) => ({ ...previous, location: areaName }));
              setGpsMessage(`Eneo limetambuliwa na kujazwa: ${areaName}`);
            } else {
              setGpsMessage("GPS imepata coordinates, lakini jina la eneo halikupatikana. Unaweza kuliandika mwenyewe.");
            }
          } catch (error) {
            console.error("Location name lookup failed:", error);
            setGpsMessage("GPS imepata coordinates, lakini jina la eneo halikupatikana. Jaribu tena au liandike mwenyewe.");
          }
        } else {
          setGpsMessage("GPS imefanikiwa kutambua eneo lako.");
        }
        setIsLocating(false);
      },
      (geoError) => {
        setIsLocating(false);
        const message = geoError.code === 1
          ? "Ruhusu GFAMOUS kutumia location kwenye mipangilio ya simu."
          : geoError.code === 2
            ? "Eneo halijatambulika. Washa GPS na ujaribu tena."
            : "Muda wa kutambua eneo umeisha. Jaribu tena.";
        setGpsMessage(message);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 }
    );
  };

  const distanceInKm = (
    first: { latitude: number; longitude: number },
    second: { latitude: number; longitude: number }
  ) => {
    const toRadians = (degrees: number) => degrees * Math.PI / 180;
    const earthRadiusKm = 6371;
    const dLat = toRadians(second.latitude - first.latitude);
    const dLon = toRadians(second.longitude - first.longitude);
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(toRadians(first.latitude)) * Math.cos(toRadians(second.latitude)) *
      Math.sin(dLon / 2) ** 2;
    return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const handleInputChange = (
    event: ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ) => {
    const { name, value } = event.target;

    setForm((previous) => ({ ...previous, [name]: value }));
    setFieldErrors((previous) => ({ ...previous, [name]: "" }));
  };

  const handleFilterChange = (
    event: ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    const { name, value } = event.target;

    setFilters((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const filteredListings = listings.filter((listing) => {
    const listingId = getListingId(listing);
    if (showFavoritesOnly && !favoriteIds.includes(listingId)) return false;
    const search = searchTerm.trim().toLowerCase();
    if (search && ![
      listing.mineralType, listing.description, listing.location, listing.sellerName,
    ].some((value) => String(value || "").toLowerCase().includes(search))) return false;
    if (String(listing.currency || "").toUpperCase() !== "PI") return false;
    const mineralSearch = filters.mineralType.trim().toLowerCase();
    const locationSearch = filters.location.trim().toLowerCase();

    if (
      mineralSearch &&
      !listing.mineralType.toLowerCase().includes(mineralSearch)
    ) {
      return false;
    }

    if (
      locationSearch &&
      !listing.location.toLowerCase().includes(locationSearch)
    ) {
      return false;
    }

    const grams = weightInGrams(
      Number(listing.weight),
      listing.weightUnit || "g"
    );

    const minWeightGrams = Number(filters.minWeight) * (filters.minWeightUnit === "kg" ? 1000 : 1);
    const maxWeightGrams = Number(filters.maxWeight) * (filters.maxWeightUnit === "kg" ? 1000 : 1);

    if (filters.minWeight !== "" && grams < minWeightGrams) {
      return false;
    }

    if (filters.maxWeight !== "" && grams > maxWeightGrams) {
      return false;
    }

    if (
      filters.currency !== "ALL" &&
      listing.currency.toUpperCase() !== filters.currency
    ) {
      return false;
    }

    if (searchGpsPosition) {
      if (typeof listing.latitude !== "number" || typeof listing.longitude !== "number") return false;
      if (distanceInKm(searchGpsPosition, { latitude: listing.latitude, longitude: listing.longitude }) > Number(gpsRadiusKm)) return false;
    }

    // Bei za sarafu tofauti hazilinganishwi pamoja.
    // Chagua TZS au USD ili kutumia kichujio cha bei.
    if (filters.currency !== "ALL") {
      if (
        filters.minPrice !== "" &&
        Number(listing.price) < Number(filters.minPrice)
      ) {
        return false;
      }

      if (
        filters.maxPrice !== "" &&
        Number(listing.price) > Number(filters.maxPrice)
      ) {
        return false;
      }
    }

    return true;
  });

  const sortedListings = [...filteredListings].sort((a, b) => {
    if (sortOrder === "price-low") return Number(a.price) - Number(b.price);
    if (sortOrder === "price-high") return Number(b.price) - Number(a.price);
    if (sortOrder === "weight-high") return weightInGrams(Number(b.weight), b.weightUnit || "g") - weightInGrams(Number(a.weight), a.weightUnit || "g");
    return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
  });

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setError("");
    setSuccess("");

    const files = Array.from(event.target.files || []);

    if (files.length > MAX_IMAGES) {
      setSelectedFiles([]);
      event.target.value = "";
      setError(t("maxFiveImages"));
      return;
    }

    for (const file of files) {
      if (!allowedImageTypes.includes(file.type)) {
        setSelectedFiles([]);
        event.target.value = "";
        setError(t("imageTypes"));
        return;
      }

      if (file.size > MAX_IMAGE_SIZE) {
        setSelectedFiles([]);
        event.target.value = "";
        setError(t("imageSize"));
        return;
      }
    }

    setSelectedFiles(files);
    setFieldErrors((previous) => ({ ...previous, images: files.length ? "" : previous.images }));
  };
    // Upload images directly from the phone to Cloudinary.
  const uploadImages = async (files: File[]): Promise<string[]> => {
    if (files.length === 0) {
      return [];
    }

    let signatureResponse;

    try {
      signatureResponse = await axiosClient.post<CloudinarySignature>(
        "/mineral-listings/images/sign"
      );
    } catch (err) {
      console.error("Cloudinary signature request failed:", err);

      if (axios.isAxiosError(err)) {
        const status = err.response?.status;

        if (status === 401) {
          throw new Error(t("sessionExpired"));
        }

        if (status === 503) {
          throw new Error(
            t("uploadUnavailable")
          );
        }

        throw new Error(
          `${t("uploadPermission")} HTTP: ${
            status || "hakuna majibu kutoka server"
          }.`
        );
      }

      throw new Error(t("uploadPermission"));
    }

    const {
      cloudName,
      apiKey,
      timestamp,
      folder,
      signature,
    } = signatureResponse.data || ({} as CloudinarySignature);

    if (!cloudName || !apiKey || !timestamp || !folder || !signature) {
      console.error(
        "Incomplete Cloudinary signature response:",
        signatureResponse.data
      );

      throw new Error(
        "Server imerudisha taarifa za Cloudinary ambazo hazijakamilika."
      );
    }

    const uploadedUrls: string[] = [];

    for (const file of files) {
      const uploadData = new FormData();

      uploadData.append("file", file);
      uploadData.append("api_key", apiKey);
      uploadData.append("timestamp", String(timestamp));
      uploadData.append("folder", folder);
      uploadData.append("signature", signature);

      let uploadResponse: Response;

      try {
        uploadResponse = await fetch(
          `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
          {
            method: "POST",
            body: uploadData,
          }
        );
      } catch (err) {
        console.error("Cloudinary network request failed:", err);

        throw new Error(
          `Pi Browser imeshindwa kuwasiliana na Cloudinary wakati wa kupakia ${file.name}. Hakikisha intaneti inafanya kazi, kisha jaribu tena. Maelezo: ${
            err instanceof Error ? err.message : "Network error"
          }`
        );
      }

      let uploadResult: {
        secure_url?: string;
        error?: { message?: string };
      };

      try {
        uploadResult = await uploadResponse.json();
      } catch (err) {
        console.error("Cloudinary returned an unreadable response:", err);

        throw new Error(
          `Cloudinary imerudisha majibu yasiyosomeka kwa picha ${file.name}. HTTP ${uploadResponse.status}.`
        );
      }

      if (!uploadResponse.ok || !uploadResult.secure_url) {
        console.error("Cloudinary upload rejected:", {
          status: uploadResponse.status,
          result: uploadResult,
          fileName: file.name,
        });

        throw new Error(
          `Cloudinary imekataa picha ${file.name}: ${
            uploadResult.error?.message ||
            `HTTP ${uploadResponse.status}`
          }`
        );
      }

      uploadedUrls.push(uploadResult.secure_url);
    }

    return uploadedUrls;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (!isAuthenticated) {
      requireAuth();
      return;
    }

    const weight = Number(form.weight);
    const price = Number(form.price);

    const errors: Record<string, string> = {};
    const requiredMessage = language === "sw" ? "Tafadhali jaza sehemu hii." : "This field is required.";
    if (!form.mineralType.trim()) errors.mineralType = requiredMessage;
    if (!form.description.trim()) errors.description = requiredMessage;
    if (!form.location.trim()) errors.location = requiredMessage;
    if (!form.phone.trim()) errors.phone = requiredMessage;
    if (!form.whatsapp.trim()) errors.whatsapp = requiredMessage;
    if (!form.weight.trim() || !Number.isFinite(weight) || weight <= 0) errors.weight = language === "sw" ? "Weka uzito sahihi unaozidi sifuri." : "Enter a valid weight greater than zero.";
    if (!form.price.trim() || !Number.isFinite(price) || price <= 0) errors.price = language === "sw" ? "Weka bei sahihi inayozidi sifuri." : "Enter a valid price greater than zero.";
    if (selectedFiles.length === 0) errors.images = language === "sw" ? "Pakia angalau picha moja ya madini. URL au link hairuhusiwi." : "Upload at least one mineral photo. URLs or links are not accepted.";
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      setError(language === "sw" ? "Rekebisha sehemu zilizoandikwa kwa rangi nyekundu kabla ya kutuma." : "Fix the fields marked in red before submitting.");
      const first = Object.keys(errors)[0];
      document.getElementById(first === "images" ? "imageFiles" : first)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setError("");

    if (selectedFiles.length > MAX_IMAGES) {
      setError(t("maxFiveImages"));
      return;
    }

    for (const file of selectedFiles) {
      if (!allowedImageTypes.includes(file.type)) {
        setError(t("imageTypes"));
        return;
      }

      if (file.size > MAX_IMAGE_SIZE) {
        setError(t("imageSize"));
        return;
      }
    }

    // Show a final review so sellers can catch incorrect location, weight,
    // price or currency before a listing is sent to moderation.
    const reviewLines = [
      "HAKIKI TANGAZO KABLA YA KUTUMA / REVIEW BEFORE SUBMITTING",
      "",
      `Madini / Mineral: ${form.mineralType.trim()}`,
      `Maelezo / Description: ${form.description.trim()}`,
      `Eneo / Location: ${form.location.trim()}`,
      `Uzito / Weight: ${weight} ${form.weightUnit}`,
      `Bei ya muuzaji / Seller asking price: ${price.toLocaleString()} ${form.currency}`,
      `Simu / Contact: ${form.phone.trim()}`,
      `WhatsApp: ${form.whatsapp.trim()}`,
      `Picha / Images: ${selectedFiles.length}`,
      "",
      `Bei yako ya muuzaji itabadilishwa kuwa makadirio ya Pi kwa FX na GCV ya USD ${(piRates?.gcvUsdPerPi || 314159).toLocaleString()} kwa Pi 1. Bei ya spot ya dhahabu ni rejea tu na haibadilishi bei yako. Mnunuzi atalipa Pi pekee. GCV ni thamani ya jamii, si kiwango rasmi.`,
      "",
      "Bonyeza OK kutuma au Cancel kurudi kurekebisha."
    ];
    if (!window.confirm(reviewLines.join("\n"))) return;

    setIsSubmitting(true);

    let currentStage = "kupakia picha kutoka Gallery";

    try {
      const uploadedUrls = await uploadImages(selectedFiles);

      currentStage = "kutuma tangazo kwenye server";

      const imageUrls = uploadedUrls;

      await axiosClient.post("/mineral-listings", {
        mineralType: form.mineralType.trim(),
        description: form.description.trim(),
        location: form.location.trim(),
        latitude: formGpsPosition?.latitude,
        longitude: formGpsPosition?.longitude,
        weight,
        weightUnit: form.weightUnit,
        askingPrice: price,
        askingCurrency: form.currency,
        phone: form.phone.trim(),
        whatsapp: form.whatsapp.trim(),
        imageUrls,
      });

      setSuccess(
        t("submitted")
      );

      setForm(initialForm);
      setFormGpsPosition(null);
      setSelectedFiles([]);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      void fetchListings();
    } catch (err) {
      console.error(
        `Error during ${currentStage}:`,
        err
      );

      const message =
        err instanceof Error
          ? err.message
          : `Imeshindikana ${currentStage}. Tafadhali jaribu tena.`;

      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };


  const handleCreateOrder = async (listing: MineralListing) => {
    const listingId = listing._id || listing.id;
    if (!listingId) {
      window.alert(language === "sw" ? "Tangazo hili halina kitambulisho halali." : "This listing has no valid ID.");
      return;
    }
    if (!isAuthenticated) {
      requireAuth();
      return;
    }
    if (creatingOrderId) return;

    setCreatingOrderId(listingId);
    try {
      const response = await axiosClient.post("/marketplace-orders", {
        listingId,
        message: "",
      });
      if (response.data?.orderId) {
        window.location.assign(`${import.meta.env.BASE_URL}orders?orderId=${encodeURIComponent(response.data.orderId)}`);
        return;
      }
      window.alert(language === "sw" ? "Ombi limetumwa. Fungua My orders kuendelea na mazungumzo." : "Request sent. Open My orders to continue the conversation.");
    } catch (err: any) {
      if (err?.response?.status === 409 && err?.response?.data?.orderId) {
        window.location.assign(`${import.meta.env.BASE_URL}orders?orderId=${encodeURIComponent(err.response.data.orderId)}`);
        return;
      }
      console.error("Create in-app order failed:", err);
      const serverMessage = err?.response?.data?.error;
      const fallback = language === "sw"
        ? "Imeshindikana kufungua mazungumzo. Hakikisha umeingia kwa Pi na ujaribu tena."
        : "Could not open the conversation. Confirm your Pi sign-in and try again.";
      window.alert(serverMessage || fallback);
    } finally {
      setCreatingOrderId("");
    }
  };

  const handleInspectionRequest = (listing: MineralListing) => {
    const listingId = listing._id || listing.id;
    if (!listingId) return;
    if (!isAuthenticated) { requireAuth(); return; }
    setInspectionTargetId(listingId);
    setInspectionReason("");
    setError("");
  };

  const submitInspectionRequest = async (event: FormEvent<HTMLFormElement>, listingId: string) => {
    event.preventDefault();
    if (!inspectionReason.trim() || isSubmittingAction) return;
    setIsSubmittingAction(true);
    setError("");
    try {
      await axiosClient.post("/mineral-listings/inspection-requests", {
        listingId,
        reason: inspectionReason.trim(),
      });
      setInspectionTargetId("");
      setInspectionReason("");
      window.alert(language === "sw"
        ? "Ombi limepokelewa. Bado hatujathibitisha wakala katika eneo hili. Tutawasiliana nawe baada ya kupitia ombi."
        : "Request received. No agent has yet been confirmed for this area. We will contact you after review.");
    } catch (err: any) {
      console.error("Inspection request failed:", err);
      setError(err?.response?.data?.error || (language === "sw" ? "Imeshindikana kutuma ombi. Jaribu tena." : "Could not submit the request. Please try again."));
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleReport = (listing: MineralListing) => {
    const listingId = listing._id || listing.id;
    if (!listingId) {
      setError(t("reportFailed"));
      return;
    }
    if (!isAuthenticated) {
      requireAuth();
      return;
    }
    setReportTargetId(listingId);
    setReportReason("");
    setError("");
  };

  const submitReport = async (event: FormEvent<HTMLFormElement>, listingId: string) => {
    event.preventDefault();
    if (!reportReason.trim() || isSubmittingAction) return;
    setIsSubmittingAction(true);
    setError("");
    try {
      await axiosClient.post(`/mineral-listings/${listingId}/report`, {
        reason: reportReason.trim(),
      });
      setReportTargetId("");
      setReportReason("");
      window.alert(t("reportThanks"));
    } catch (err: any) {
      console.error("Error reporting listing:", err);
      setError(err?.response?.data?.error || t("reportFailed"));
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const onSendTestNotification = () => {
    if (!user?.uid) return;

    axiosClient.post("/notifications/send", {
      notifications: [
        {
          title: "Test Notification",
          body: "This is a test notification",
          user_uid: user.uid,
          subroute: "/shop",
        },
      ],
    }).catch((err) => {
      console.error("Notification error:", err);
    });
  };
    return (
    <>
      <Header
        user={user}
        onSignIn={signIn}
        onSignOut={signOut}
        onSendTestNotification={onSendTestNotification}
        isLoading={isAuthLoading}
      />

      <main style={pageStyle}>
        <section
          style={{
            background: "linear-gradient(135deg, #f7d45b 0%, #e9b936 58%, #d8aa35 100%)",
            color: "#17243b",
            padding: "35px 20px",
            borderRadius: "14px",
            marginBottom: "25px",
            textAlign: "center",
          }}
        >
          <h1 style={{ margin: "0 0 12px" }}>
            GFAMOUS MINERAL MARKET
          </h1>

          <p style={{ lineHeight: 1.6 }}>
            {t("welcome")}
          </p>

          <p style={{ fontSize: "14px", fontWeight: 700 }}>
            {t("tagline")}
          </p>

          <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: 12, marginTop: 20 }}>
            <a href="#mineral-listings" style={{ ...buttonStyle, background: "#10213b", border: "2px solid #10213b", textDecoration: "none", display: "inline-block" }}>
              Browse Mineral Listings / Tazama Madini
            </a>
            <a href="#submit-listing" style={{ ...buttonStyle, background: "#fff", color: "#10213b", border: "2px solid #10213b", textDecoration: "none", display: "inline-block" }}>
              Sell Minerals / Uza Madini
            </a>
          </div>
        </section>

        <section aria-live="polite" style={{ ...cardStyle, background: "#fffaf0" }}>
          <h2 style={{ marginTop: 0 }}>Live Gold Market Reference / Bei ya Soko la Dhahabu</h2>
          {goldMarketPrice ? (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
                <div><small>24K · USD / gram</small><div style={{ fontSize: 22, fontWeight: 800 }}>${goldMarketPrice.priceUsdPerGram.toFixed(2)}</div></div>
                <div><small>22K · USD / gram (reference)</small><div style={{ fontSize: 22, fontWeight: 800 }}>\${(goldMarketPrice.priceUsdPerGram * 22 / 24).toFixed(2)}</div></div>
                <div><small>18K · USD / gram (reference)</small><div style={{ fontSize: 22, fontWeight: 800 }}>\${(goldMarketPrice.priceUsdPerGram * 18 / 24).toFixed(2)}</div></div>
                <div><small>24K · TZS / gram (reference)</small><div style={{ fontSize: 22, fontWeight: 800 }}>{piRates?.rates?.TZS ? formatEquivalent(goldMarketPrice.priceUsdPerGram * piRates.rates.TZS, "TZS") : "—"}</div></div>
              </div>
              <p style={{ marginBottom: 4, fontSize: 13, color: "#5f6470" }}>Global spot: {goldMarketPrice.priceUsdPerOunce.toLocaleString(undefined, { maximumFractionDigits: 2 })} USD/troy oz · Updated: {new Date(goldMarketPrice.updatedAt).toLocaleString()} {goldMarketPrice.stale ? "· STALE DATA" : ""}</p>
              <small style={{ color: "#5f6470" }}>Source: <a href="https://gold-api.com/" target="_blank" rel="noreferrer">Gold-API.com</a>. 1 troy ounce = 31.1034768 g. 22K/18K are purity estimates, not dealer quotes. Spot is reference only; seller sets the asking price.</small>
            </>
          ) : <p role="status" style={{ color: "#8a641c" }}>Live gold reference is temporarily unavailable. Seller prices and Pi estimates remain independent.</p>}
        </section>

        <section id="mineral-listings" style={cardStyle}>
          <h2>{t("listings")}</h2>

          <p style={{ color: "#666" }}>
            {t("approvedOnly")}
          </p>

          <button
            type="button"
            style={buttonStyle}
            onClick={() => void fetchListings()}
            disabled={isLoadingListings}
          >
            {isLoadingListings ? t("loading") : t("refresh")}
          </button>

          {isLoadingListings && <p>{t("loadingListings")}</p>}

          {error && (
            <p role="alert" style={{ color: "#b00020" }}>
              {error}
            </p>
          )}

          {!isLoadingListings && listings.length === 0 && !error && (
            <p>
              {t("noListings")}
            </p>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(150px, 220px)", gap: 10, marginTop: 18 }}>
            <input
              aria-label={language === "sw" ? "Tafuta madini, maelezo au eneo" : "Search minerals, details or location"}
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder={language === "sw" ? "Tafuta madini, eneo au maelezo..." : "Search mineral, location or details..."}
              style={{ ...inputStyle, marginBottom: 0 }}
            />
            <select aria-label={language === "sw" ? "Panga matangazo" : "Sort listings"} value={sortOrder} onChange={(event) => setSortOrder(event.target.value as typeof sortOrder)} style={{ ...inputStyle, marginBottom: 0 }}>
              <option value="newest">{language === "sw" ? "Mpya kwanza" : "Newest first"}</option>
              <option value="price-low">{language === "sw" ? "Bei: ndogo kwanza" : "Price: low to high"}</option>
              <option value="price-high">{language === "sw" ? "Bei: kubwa kwanza" : "Price: high to low"}</option>
              <option value="weight-high">{language === "sw" ? "Uzito: mkubwa kwanza" : "Weight: high to low"}</option>
            </select>
          </div>
          <button type="button" onClick={() => setShowFavoritesOnly((value) => !value)} style={{ ...buttonStyle, marginTop: 10, background: showFavoritesOnly ? "#8a641c" : "#344054" }}>
            {showFavoritesOnly ? (language === "sw" ? "Onyesha matangazo yote" : "Show all listings") : (language === "sw" ? `Zilizohifadhiwa ★ (${favoriteIds.length})` : `Saved favorites ★ (${favoriteIds.length})`)}
          </button>

          {/* Filters zinaonekana hata kama hakuna matangazo */}
          <div
            style={{
              background: "#fff8e5",
              border: "1px solid #d8aa35",
              borderRadius: "10px",
              padding: "15px",
              marginTop: "20px",
            }}
          >
            <h3>{t("filters")}</h3>

            <label htmlFor="filterMineral">{t("mineralType")}</label>
            <select
              id="filterMineral"
              name="mineralType"
              value={filters.mineralType}
              onChange={handleFilterChange}
              style={inputStyle}
            >
              <option value="">Madini yote / All minerals</option>
              {Array.from(new Set([
                ...MINERAL_OPTIONS.map((item) => item.value),
                ...listings.map((item) => item.mineralType).filter(Boolean),
              ])).sort().map((type) => {
                const option = MINERAL_OPTIONS.find((item) => item.value.toLowerCase() === type.toLowerCase());
                return <option key={type} value={type}>{option?.label || type}</option>;
              })}
            </select>

            <button
              type="button"
              style={{ ...buttonStyle, marginBottom: "12px", background: "#b8860b" }}
              disabled={isLocating}
              onClick={() => requestDeviceLocation(setSearchGpsPosition)}
            >
              {isLocating ? "Inatafuta GPS..." : searchGpsPosition ? "Tumia upya GPS yangu" : "Tafuta madini karibu nami (GPS)"}
            </button>
            {searchGpsPosition && (
              <div style={{ marginBottom: "12px", fontSize: "13px" }}>
                GPS: {searchGpsPosition.latitude}, {searchGpsPosition.longitude}
                <button type="button" onClick={() => setSearchGpsPosition(null)} style={{ ...buttonStyle, padding: "6px 10px", marginLeft: "8px", background: "#555" }}>Zima GPS</button>
                <label htmlFor="gpsRadiusKm" style={{ display: "block", marginTop: "8px" }}>Umbali wa kutafuta</label>
                <select id="gpsRadiusKm" value={gpsRadiusKm} onChange={(event) => setGpsRadiusKm(event.target.value)} style={inputStyle}>
                  <option value="10">Ndani ya km 10</option>
                  <option value="25">Ndani ya km 25</option>
                  <option value="50">Ndani ya km 50</option>
                  <option value="100">Ndani ya km 100</option>
                  <option value="250">Ndani ya km 250</option>
                  <option value="500">Ndani ya km 500</option>
                  <option value="1000">Ndani ya km 1,000</option>
                </select>
              </div>
            )}
            {gpsMessage && <p role="status" style={{ color: "#8a641c" }}>{gpsMessage}</p>}

            <label htmlFor="filterLocation">Location / Eneo</label>
            <select
              id="filterLocation"
              name="location"
              value={filters.location}
              onChange={handleFilterChange}
              style={inputStyle}
            >
              <option value="">Maeneo yote</option>
              {Array.from(new Set(listings.map((item) => item.location).filter(Boolean))).sort().map((place) => (
                <option key={place} value={place}>{place}</option>
              ))}
            </select>

            <label htmlFor="filterMinWeight">{t("minWeight")}</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                id="filterMinWeight"
                name="minWeight"
                type="number"
                min="0"
                value={filters.minWeight}
                onChange={handleFilterChange}
                placeholder="1"
                style={{ ...inputStyle, flex: 1 }}
              />
              <select name="minWeightUnit" value={filters.minWeightUnit} onChange={handleFilterChange} style={{ ...inputStyle, width: "95px" }}>
                <option value="g">g</option>
                <option value="kg">kg</option>
              </select>
            </div>

            <label htmlFor="filterMaxWeight">{t("maxWeight")}</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                id="filterMaxWeight"
                name="maxWeight"
                type="number"
                min="0"
                value={filters.maxWeight}
                onChange={handleFilterChange}
                placeholder="1000"
                style={{ ...inputStyle, flex: 1 }}
              />
              <select name="maxWeightUnit" value={filters.maxWeightUnit} onChange={handleFilterChange} style={{ ...inputStyle, width: "95px" }}>
                <option value="g">g</option>
                <option value="kg">kg</option>
              </select>
            </div>

            <label htmlFor="filterCurrency">{t("currency")}</label>
            <select
              id="filterCurrency"
              name="currency"
              value={filters.currency}
              onChange={handleFilterChange}
              style={inputStyle}
            >
              <option value="PI">Pi (π) only</option>
            </select>

            <label htmlFor="filterMinPrice">Min Price (π) / Bei ya chini (Pi)</label>
            <input
              id="filterMinPrice"
              name="minPrice"
              type="number"
              min="0"
              value={filters.minPrice}
              onChange={handleFilterChange}
              placeholder={t("minPricePlaceholder")}
              style={inputStyle}
            />

            <label htmlFor="filterMaxPrice">Max Price (π) / Bei ya juu (Pi)</label>
            <input
              id="filterMaxPrice"
              name="maxPrice"
              type="number"
              min="0"
              value={filters.maxPrice}
              onChange={handleFilterChange}
              placeholder={t("maxPricePlaceholder")}
              style={inputStyle}
            />

            <button
              type="button"
              style={{ ...buttonStyle, background: "#555" }}
              onClick={() => setFilters(initialFilters)}
            >
              {t("clearFilters")}
            </button>

            <p>
              <strong>
                {t("results")}: {filteredListings.length} {t("of")} {listings.length} {t("listingsWord")}
              </strong>
            </p>
          </div>

          {!isLoadingListings &&
            listings.length > 0 &&
            filteredListings.length === 0 && (
              <p>{t("noMatches")}</p>
            )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))",
              gap: "16px",
              marginTop: "20px",
            }}
          >
            {sortedListings.map((listing, index) => (
              <article
                key={listing._id || listing.id || index}
                style={{
                  border: "1px solid #ddd",
                  borderRadius: "10px",
                  overflow: "hidden",
                  background: "white",
                }}
              >
                {listing.imageUrls && listing.imageUrls.length > 0 ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                      gap: "4px",
                    }}
                  >
                    {listing.imageUrls.map((imageUrl, imageIndex) => (
                      <img
                        key={`${imageUrl}-${imageIndex}`}
                        src={imageUrl}
                        alt={`${listing.mineralType} picha ${imageIndex + 1}`}
                        loading="lazy"
                        style={{
                          width: "100%",
                          height: "150px",
                          objectFit: "cover",
                        }}
                        onClick={() => { setSelectedListing(listing); setSelectedImageIndex(imageIndex); }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedListing(listing); setSelectedImageIndex(imageIndex); } }}
                        onError={(event) => {
                          event.currentTarget.style.display = "none";
                        }}
                        aria-label={language === "sw" ? "Fungua picha kubwa" : "Open larger photo"}
                      />
                    ))}
                  </div>
                ) : (
                  <div
                    style={{
                      height: "130px",
                      background: "#eeeeee",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "#666",
                    }}
                  >
                    {t("noImage")}
                  </div>
                )}

                <div style={{ padding: "15px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <h3 style={{ marginTop: 0 }}>{listing.mineralType}</h3>
                    <button type="button" aria-label={favoriteIds.includes(getListingId(listing)) ? "Remove from favorites" : "Save to favorites"} onClick={() => toggleFavorite(listing)} style={{ border: "1px solid #e5c66c", borderRadius: 8, background: "#fff8e5", padding: "7px 10px", cursor: "pointer", color: "#8a641c", fontSize: 18 }}>
                      {favoriteIds.includes(getListingId(listing)) ? "★" : "☆"}
                    </button>
                  </div>
                  <p style={{ color: listing.sellerOnline ? "#16803c" : "#777", fontWeight: 700, fontSize: "0.88rem", margin: "4px 0 8px" }} aria-label="Seller availability">
                    {listing.sellerOnline
                      ? (language === "sw" ? "● Muuzaji yupo mtandaoni" : "● Seller online")
                      : (language === "sw"
                        ? `○ Muuzaji hayupo mtandaoni${listing.sellerLastSeenAt ? ` · Alionekana ${new Date(listing.sellerLastSeenAt).toLocaleString()}` : ""}`
                        : `○ Seller offline${listing.sellerLastSeenAt ? ` · Last seen ${new Date(listing.sellerLastSeenAt).toLocaleString()}` : ""}`)}
                  </p>
                  <p style={{ color: "#8a641c", fontWeight: 600, fontSize: "0.9rem" }}>
                    {language === "sw"
                      ? "Muuzaji: hajathibitishwa na GFAMOUS"
                      : language === "fr"
                        ? "Vendeur : non vérifié par GFAMOUS"
                        : language === "ar"
                          ? "البائع: لم يتم التحقق منه بواسطة GFAMOUS"
                          : language === "zh"
                            ? "卖家：GFAMOUS 尚未核实"
                            : language === "es"
                              ? "Vendedor: no verificado por GFAMOUS"
                              : language === "pt"
                                ? "Vendedor: não verificado pela GFAMOUS"
                                : "Seller: not verified by GFAMOUS"}
                  </p>
                  <p>{listing.description}</p>

                  <p>
                    <strong>{t("location")}:</strong> {listing.location}
                    {typeof listing.latitude === "number" && typeof listing.longitude === "number" && (
                      <>{" · "}<a href={`https://www.google.com/maps?q=${listing.latitude},${listing.longitude}`} target="_blank" rel="noreferrer">Fungua ramani</a></>
                    )}
                  </p>

                  <p>
                    <strong>{t("weight")}:</strong> {listing.weight}{" "}
                    {listing.weightUnit}
                  </p>
                  {listing.mineralType.toLowerCase().includes("gold") && goldMarketPrice && (
                    <div style={{ background: "#fff8e5", border: "1px solid #e5c66c", borderRadius: 8, padding: 10, margin: "8px 0", fontSize: 13 }}>
                      <strong>24K global spot reference / Rejea ya soko (24K):</strong><br />
                      {formatEquivalent(goldMarketPrice.priceUsdPerGram * weightInGrams(Number(listing.weight), listing.weightUnit || "g"), "USD")}
                      {piRates?.rates?.TZS ? <> · {formatEquivalent(goldMarketPrice.priceUsdPerGram * weightInGrams(Number(listing.weight), listing.weightUnit || "g") * piRates.rates.TZS, "TZS")}</> : null}
                      <div style={{ color: "#6b6250" }}>Reference only; actual value depends on karat/purity, testing, condition and seller terms.</div>
                    </div>
                  )}

                  <p style={{ marginBottom: 3 }}>
                    <strong>{t("price")}:</strong>{" "}
                    {listing.price.toLocaleString(undefined, { maximumFractionDigits: 7 })} π
                  </p>
                  {listing.askingPrice && listing.askingCurrency && (
                    <div style={{ color: "#5f6470", fontSize: 13, marginBottom: 10 }}>
                      <div>Bei ya muuzaji / Seller price: <strong>{formatEquivalent(Number(listing.askingPrice), listing.askingCurrency)}</strong></div>
                      <small>Imehesabiwa kwa GCV: USD 314,159 = 1 π · GCV ni thamani ya jamii, si kiwango rasmi.</small>
                    </div>
                  )}

                  <p>
                    <strong>{t("sellerContact")}:</strong> {listing.phone || listing.contact || "—"}<br />
                    <strong>WhatsApp:</strong> {listing.whatsapp || listing.phone || listing.contact || "—"}
                  </p>

                  <button type="button" onClick={() => { setSelectedListing(listing); setSelectedImageIndex(0); }} style={{ ...buttonStyle, background: "#344054", marginTop: 8, width: "100%" }}>
                    {language === "sw" ? "Tazama maelezo yote" : "View full details"}
                  </button>
                  <button type="button" onClick={() => void shareListing(listing)} style={{ ...buttonStyle, background: "#475467", marginTop: 8, width: "100%" }}>
                    {language === "sw" ? "Shiriki tangazo" : "Share listing"}
                  </button>
                  <button type="button" onClick={() => void handleCreateOrder(listing)} disabled={!!creatingOrderId} style={{ ...buttonStyle, background: "#b8860b", marginTop: "10px", width: "100%", opacity: creatingOrderId === (listing._id || listing.id) ? 0.65 : 1 }}>
                    {creatingOrderId === (listing._id || listing.id)
                      ? (language === "sw" ? "Inatuma ombi..." : "Sending request...")
                      : language === "sw" ? "Chat sasa" : language === "fr" ? "Discuter maintenant" : language === "ar" ? "ابدأ المحادثة" : language === "zh" ? "立即聊天" : language === "es" ? "Chatear ahora" : language === "pt" ? "Conversar agora" : "Chat now"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReport(listing)}
                    style={{
                      ...buttonStyle,
                      background: "#8b2929",
                      marginTop: "8px",
                    }}
                  >
                    {t("report")}
                  </button>
                  <button type="button" onClick={() => void handleInspectionRequest(listing)} style={{ ...buttonStyle, background: "#8a641c", marginTop: "8px", width: "100%" }}>
                    {language === "sw" ? "Omba ukaguzi huru" : language === "fr" ? "Demander une inspection" : language === "ar" ? "طلب فحص مستقل" : language === "zh" ? "申请独立检验" : language === "es" ? "Solicitar inspección" : language === "pt" ? "Solicitar inspeção" : "Request independent inspection"}
                  </button>
                  {inspectionTargetId === (listing._id || listing.id) && (
                    <form onSubmit={(event) => void submitInspectionRequest(event, inspectionTargetId)} style={{ marginTop: 10, padding: 12, background: "#fff8e5", borderRadius: 8 }}>
                      <label htmlFor={`inspection-reason-${listing._id || listing.id}`}>{language === "sw" ? "Eleza unachotaka kikaguliwe" : "What should be inspected?"}</label>
                      <textarea id={`inspection-reason-${listing._id || listing.id}`} value={inspectionReason} onChange={(event) => setInspectionReason(event.target.value)} maxLength={1000} required style={{ ...inputStyle, minHeight: 75 }} />
                      <button type="submit" disabled={isSubmittingAction || !inspectionReason.trim()} style={{ ...buttonStyle, opacity: isSubmittingAction || !inspectionReason.trim() ? 0.6 : 1 }}>{isSubmittingAction ? (language === "sw" ? "Inatuma..." : "Sending...") : (language === "sw" ? "Tuma ombi la ukaguzi" : "Submit inspection request")}</button>
                      <button type="button" onClick={() => setInspectionTargetId("")} style={{ ...buttonStyle, marginLeft: 8, background: "#666" }}>{language === "sw" ? "Ghairi" : "Cancel"}</button>
                    </form>
                  )}
                  {reportTargetId === (listing._id || listing.id) && (
                    <form onSubmit={(event) => void submitReport(event, reportTargetId)} style={{ marginTop: 10, padding: 12, background: "#fff0f0", borderRadius: 8 }}>
                      <label htmlFor={`report-reason-${listing._id || listing.id}`}>{language === "sw" ? "Sababu ya kuripoti tangazo" : "Why are you reporting this listing?"}</label>
                      <textarea id={`report-reason-${listing._id || listing.id}`} value={reportReason} onChange={(event) => setReportReason(event.target.value)} maxLength={1000} required style={{ ...inputStyle, minHeight: 75 }} />
                      <button type="submit" disabled={isSubmittingAction || !reportReason.trim()} style={{ ...buttonStyle, background: "#8b2929", opacity: isSubmittingAction || !reportReason.trim() ? 0.6 : 1 }}>{isSubmittingAction ? (language === "sw" ? "Inatuma..." : "Sending...") : (language === "sw" ? "Tuma ripoti" : "Submit report")}</button>
                      <button type="button" onClick={() => setReportTargetId("")} style={{ ...buttonStyle, marginLeft: 8, background: "#666" }}>{language === "sw" ? "Ghairi" : "Cancel"}</button>
                    </form>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>

        <section id="submit-listing" style={cardStyle}>
          <h2>{t("submitListing")}</h2>

          <p style={{ color: "#666" }}>
            {t("sellerIntro")}
          </p>

          {!isAuthenticated && (
            <p>
              {t("signInToSubmit")}
            </p>
          )}

          {/* Run our own validation so errors are shown in the form in red instead of only browser pop-ups. */}
          <form onSubmit={handleSubmit} noValidate>
            <label htmlFor="mineralType">{t("mineralType")} *</label>
            <select
              id="mineralType"
              name="mineralType"
              value={form.mineralType}
              onChange={handleInputChange}
              style={{ ...inputStyle, borderColor: fieldErrors.mineralType ? "#dc2626" : inputStyle.border }}
              required
            >
              <option value="">Chagua aina ya madini / Select mineral</option>
              {MINERAL_OPTIONS.map((mineral) => (
                <option key={mineral.value} value={mineral.value}>{mineral.label}</option>
              ))}
            </select>

            <label htmlFor="description">{t("description")} *</label>
            <textarea
              id="description"
              name="description"
              value={form.description}
              onChange={handleInputChange}
              placeholder={t("mineralDetailsPlaceholder")}
              style={{ ...inputStyle, minHeight: "100px" }}
              required
            />
            {fieldErrors.description && <p role="alert" style={{ color: "#dc2626", fontWeight: 700, marginTop: -10 }}>{fieldErrors.description}</p>}
            {fieldErrors.mineralType && <p role="alert" style={{ color: "#dc2626", fontWeight: 700, marginTop: -10 }}>{fieldErrors.mineralType}</p>}

            <label htmlFor="locationPreset">Chagua eneo (hiari)</label>
            <select
              id="locationPreset"
              value=""
              onChange={(event) => {
                if (event.target.value) {
                  setForm((previous) => ({ ...previous, location: event.target.value }));
                }
              }}
              style={inputStyle}
            >
              <option value="">Chagua eneo au andika hapa chini</option>
              <option value="Nyamongo, Mara, Tanzania">Nyamongo, Mara, Tanzania</option>
              <option value="Tarime, Mara, Tanzania">Tarime, Mara, Tanzania</option>
              <option value="Mwanza, Tanzania">Mwanza, Tanzania</option>
              <option value="Geita, Tanzania">Geita, Tanzania</option>
              <option value="Shinyanga, Tanzania">Shinyanga, Tanzania</option>
              <option value="Dar es Salaam, Tanzania">Dar es Salaam, Tanzania</option>
              <option value="Other">Other / Eneo jingine</option>
            </select>
            <label htmlFor="location">{t("location")} *</label>
            <button
              type="button"
              style={{ ...buttonStyle, marginBottom: "10px", background: "#b8860b" }}
              disabled={isLocating}
              onClick={() => requestDeviceLocation(setFormGpsPosition, true)}
            >
              {isLocating ? "Inatambua eneo..." : formGpsPosition ? "Sasisha GPS ya tangazo" : "Tambua eneo langu kwa GPS"}
            </button>
            {formGpsPosition && (
              <p style={{ fontSize: "13px", color: "#555" }}>
                GPS imehifadhiwa: {formGpsPosition.latitude}, {formGpsPosition.longitude}. Weka pia jina la eneo ili wanunuzi walielewe.
              </p>
            )}
            <input
              id="location"
              name="location"
              value={form.location}
              onChange={handleInputChange}
              placeholder={t("locationPlaceholder")}
              style={{ ...inputStyle, borderColor: fieldErrors.location ? "#dc2626" : inputStyle.border }}
              required
            />
            {fieldErrors.location && <p role="alert" style={{ color: "#dc2626", fontWeight: 700, marginTop: -10 }}>{fieldErrors.location}</p>}

            <label htmlFor="weight">{t("weight")} *</label>
            <input
              id="weight"
              name="weight"
              type="number"
              min="0.001"
              step="any"
              value={form.weight}
              onChange={handleInputChange}
              placeholder={t("weightPlaceholder")}
              style={{ ...inputStyle, borderColor: fieldErrors.weight ? "#dc2626" : inputStyle.border }}
              required
            />
            {fieldErrors.weight && <p role="alert" style={{ color: "#dc2626", fontWeight: 700, marginTop: -10 }}>{fieldErrors.weight}</p>}

            <label htmlFor="weightUnit">{t("weightUnit")}</label>
            <select
              id="weightUnit"
              name="weightUnit"
              value={form.weightUnit}
              onChange={handleInputChange}
              style={inputStyle}
            >
              <option value="kg">{t("kilogram")}</option>
              <option value="g">{t("gram")}</option>
            </select>

            <label htmlFor="price">Bei unayotaka kuuza / Seller asking price *</label>
            <input
              id="price"
              name="price"
              type="number"
              min="0.01"
              step="any"
              value={form.price}
              onChange={handleInputChange}
              placeholder={t("pricePlaceholder")}
              style={{ ...inputStyle, borderColor: fieldErrors.price ? "#dc2626" : inputStyle.border }}
              required
            />
            {fieldErrors.price && <p role="alert" style={{ color: "#dc2626", fontWeight: 700, marginTop: -10 }}>{fieldErrors.price}</p>}

            <label htmlFor="currency">Sarafu ya bei ya muuzaji / Seller price currency</label>
            <select id="currency" name="currency" value={form.currency} onChange={handleInputChange} style={inputStyle} required>
              <option value="TZS">Tanzanian Shilling (TZS)</option>
              <option value="KES">Kenyan Shilling (KES)</option>
              <option value="UGX">Ugandan Shilling (UGX)</option>
              <option value="RWF">Rwandan Franc (RWF)</option>
              <option value="BIF">Burundian Franc (BIF)</option>
              <option value="ZMW">Zambian Kwacha (ZMW)</option>
              <option value="MWK">Malawian Kwacha (MWK)</option>
              <option value="USD">US Dollar (USD)</option>
              <option value="EUR">Euro (EUR)</option>
              <option value="GBP">British Pound (GBP)</option>
              <option value="AED">UAE Dirham (AED)</option>
              <option value="CNY">Chinese Yuan (CNY)</option>
              <option value="INR">Indian Rupee (INR)</option>
              <option value="JPY">Japanese Yen (JPY)</option>
              <option value="AUD">Australian Dollar (AUD)</option>
              <option value="ZAR">South African Rand (ZAR)</option>
              <option value="NGN">Nigerian Naira (NGN)</option>
              <option value="GHS">Ghanaian Cedi (GHS)</option>
            </select>
            <p style={{ marginTop: -8, color: "#5f6470", fontSize: 13 }}>
              Weka bei yako ya kuuza kwa sarafu uliyochagua. Mfumo hukadiria Pi kwa FX + GCV; bei ya dhahabu ya dunia ni rejea tu na haibadilishi bei yako.
            </p>
            {piRates && Number(form.price) > 0 && piRates.rates?.[form.currency] && (
              <div style={{ background: "#fff8e7", border: "1px solid #e5c66c", borderRadius: 10, padding: 12, marginBottom: 14 }}>
                <strong>Makadirio ya malipo / Estimated Pi amount</strong>
                <div style={{ fontSize: 22, fontWeight: 800, color: "#8a650c" }}>
                  {(Number(form.price) / piRates.rates[form.currency] / piRates.gcvUsdPerPi).toFixed(7)} π
                </div>
                <small>GCV reference: USD {piRates.gcvUsdPerPi.toLocaleString()} per Pi. Community valuation only.</small>
              </div>
            )}

            <label htmlFor="phone">{t("sellerContact")} *</label>
            <input
              id="phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={form.phone}
              onChange={handleInputChange}
              placeholder="+255 7XX XXX XXX"
              style={{ ...inputStyle, borderColor: fieldErrors.phone ? "#dc2626" : inputStyle.border }}
              required
            />
            {fieldErrors.phone && <p role="alert" style={{ color: "#dc2626", fontWeight: 700, marginTop: -10 }}>{fieldErrors.phone}</p>}

            <label htmlFor="whatsapp">WhatsApp Number *</label>
            <input
              id="whatsapp"
              name="whatsapp"
              type="tel"
              inputMode="tel"
              value={form.whatsapp}
              onChange={handleInputChange}
              placeholder="+255 7XX XXX XXX"
              style={{ ...inputStyle, borderColor: fieldErrors.whatsapp ? "#dc2626" : inputStyle.border }}
              required
            />
            {fieldErrors.whatsapp && <p role="alert" style={{ color: "#dc2626", fontWeight: 700, marginTop: -10 }}>{fieldErrors.whatsapp}</p>}

            <label htmlFor="imageFiles">{language === "sw" ? "Picha za madini *" : "Mineral photos *"}</label>
            <input
              ref={fileInputRef}
              id="imageFiles"
              name="imageFiles"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              required
              aria-invalid={!!fieldErrors.images}
              onChange={handleFileChange}
              style={{ ...inputStyle, borderColor: fieldErrors.images ? "#dc2626" : inputStyle.border }}
            />
            <p style={{ fontSize: 13, color: "#64748b" }}>{language === "sw" ? "Chagua picha halisi kutoka Gallery: JPG, PNG au WEBP; picha 1–5; kila moja hadi MB 5. Usiweke URL/link." : "Choose actual photos from your gallery: JPG, PNG or WEBP; 1–5 photos; max 5 MB each. Do not paste URLs/links."}</p>
            {fieldErrors.images && <p role="alert" style={{ color: "#dc2626", fontWeight: 700 }}>{fieldErrors.images}</p>}

            <p style={{ fontSize: "13px", color: "#666" }}>
              {t("imageRules")}
            </p>

            {selectedFiles.length > 0 && (
              <div
                style={{
                  background: "#fff8e5",
                  padding: "12px",
                  borderRadius: "7px",
                  marginBottom: "14px",
                }}
              >
                <strong>{t("selectedImages")}: {selectedFiles.length}</strong>

                {selectedFiles.map((file, index) => (
                  <p
                    key={`${file.name}-${index}`}
                    style={{ fontSize: "13px" }}
                  >
                    {file.name} - {(file.size / (1024 * 1024)).toFixed(2)} MB
                  </p>
                ))}

                <button
                  type="button"
                  style={{
                    ...buttonStyle,
                    background: "#8b2929",
                    padding: "8px 12px",
                  }}
                  onClick={() => {
                    setSelectedFiles([]);

                    if (fileInputRef.current) {
                      fileInputRef.current.value = "";
                    }
                  }}
                >
                  {t("removeImages")}
                </button>
              </div>
            )}

            {success && (
              <p
                role="status"
                style={{ color: "#10213b", fontWeight: "bold" }}
              >
                {success}
              </p>
            )}

            {error && (
              <p role="alert" style={{ color: "#b00020" }}>
                {error}
              </p>
            )}

            <button
              type="submit"
              style={{
                ...buttonStyle,
                width: "100%",
                opacity: isSubmitting ? 0.6 : 1,
              }}
              disabled={isSubmitting}
            >
              {isSubmitting
                ? t("uploadingSubmitting")
                : t("submit")}
            </button>
          </form>
        </section>

        <footer
          style={{
            textAlign: "center",
            padding: "20px",
            color: "#666",
            fontSize: "13px",
          }}
        >
          <p>GFAMOUS MINERAL MARKET</p>
          <p>{t("footerContact")}: gfamous133@gmail.com</p>

          <p>
            <a href="https://gfamous133-hub.github.io/demo/privacy-policy.html">
              {t("privacy")}
            </a>
            {" | "}
            <a href="https://gfamous133-hub.github.io/demo/terms-of-service.html">
              {t("terms")}
            </a>
          </p>
        </footer>
      </main>

      {selectedListing && (
        <div role="dialog" aria-modal="true" aria-label={language === "sw" ? "Maelezo ya tangazo" : "Listing details"} onClick={(event) => { if (event.target === event.currentTarget) setSelectedListing(null); }} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(8, 15, 28, 0.82)", display: "flex", alignItems: "center", justifyContent: "center", padding: 14 }}>
          <div style={{ width: "100%", maxWidth: 760, maxHeight: "92vh", overflowY: "auto", background: "#fff", borderRadius: 16, padding: 18, color: "#17243b" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <h2 style={{ margin: "0 0 12px" }}>{selectedListing.mineralType}</h2>
              <button type="button" onClick={() => setSelectedListing(null)} aria-label="Close details" style={{ ...buttonStyle, background: "#344054", padding: "8px 12px" }}>✕</button>
            </div>
            {(() => {
              const images = (selectedListing.imageUrls || []).filter((url) => {
                try { return new URL(url).protocol === "https:"; } catch { return false; }
              });
              return images.length ? (
                <div>
                  <img src={images[Math.min(selectedImageIndex, images.length - 1)]} alt={selectedListing.mineralType} style={{ width: "100%", maxHeight: 420, objectFit: "contain", background: "#f2f4f7", borderRadius: 10 }} />
                  {images.length > 1 && <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginTop: 10 }}>
                    <button type="button" onClick={() => setSelectedImageIndex((index) => (index - 1 + images.length) % images.length)} style={buttonStyle}>‹</button>
                    <span>{selectedImageIndex + 1} / {images.length}</span>
                    <button type="button" onClick={() => setSelectedImageIndex((index) => (index + 1) % images.length)} style={buttonStyle}>›</button>
                  </div>}
                  {images.length > 1 && <div style={{ display: "flex", gap: 8, overflowX: "auto", marginTop: 10 }}>
                    {images.map((url, index) => <button key={url + index} type="button" onClick={() => setSelectedImageIndex(index)} aria-label={`Photo ${index + 1}`} style={{ padding: 2, border: selectedImageIndex === index ? "2px solid #b8860b" : "1px solid #ddd", borderRadius: 8, background: "#fff", flex: "0 0 70px" }}><img src={url} alt="" style={{ width: 64, height: 54, objectFit: "cover", borderRadius: 5 }} /></button>)}
                  </div>}
                </div>
              ) : <div style={{ padding: 30, background: "#f2f4f7", textAlign: "center", borderRadius: 10 }}>{language === "sw" ? "Picha haijapatikana." : "No photo available."}</div>;
            })()}
            <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{selectedListing.description}</p>
            <p><strong>{t("location")}:</strong> {selectedListing.location}</p>
            <p><strong>{t("weight")}:</strong> {selectedListing.weight} {selectedListing.weightUnit}</p>
            <p><strong>{t("price")}:</strong> {Number(selectedListing.price).toLocaleString(undefined, { maximumFractionDigits: 7 })} π</p>
            {selectedListing.askingPrice && selectedListing.askingCurrency && <p><strong>{language === "sw" ? "Bei ya muuzaji" : "Seller asking price"}:</strong> {formatEquivalent(Number(selectedListing.askingPrice), selectedListing.askingCurrency)}</p>}
            <p><strong>{t("sellerContact")}:</strong> {selectedListing.phone || selectedListing.contact || "—"} · <strong>WhatsApp:</strong> {selectedListing.whatsapp || selectedListing.phone || "—"}</p>
            <p style={{ color: "#8a641c", fontSize: 13 }}>{language === "sw" ? "Tangazo limeidhinishwa kuonekana sokoni; hii si uthibitisho wa kitaalamu wa ubora au uhalisia wa madini." : "This listing was approved for marketplace display; this is not professional certification of mineral quality or authenticity."}</p>
            <button type="button" onClick={() => { const item = selectedListing; setSelectedListing(null); void handleCreateOrder(item); }} style={{ ...buttonStyle, width: "100%", background: "#b8860b" }}>{language === "sw" ? "Chat na muuzaji" : "Chat with seller"}</button>
            <button type="button" onClick={() => void shareListing(selectedListing)} style={{ ...buttonStyle, width: "100%", marginTop: 8, background: "#475467" }}>{language === "sw" ? "Shiriki tangazo" : "Share listing"}</button>
          </div>
        </div>
      )}

      {showSignIn && (
        <SignIn
          onSignIn={signIn}
          onModalClose={closeSignIn}
          disabled={isAuthLoading}
        />
      )}
    </>
  );
};

export default Shop;
