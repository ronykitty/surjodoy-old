export interface HeroSlide {
  id: string;
  title: string;
  subtitle: string;
  location: string;
  imageUrl: string;
}

export interface ProgramItem {
  code: string;
  title: string;
  summary: string;
  highlight: string;
  imageUrl: string;
}

export interface AboutPillar {
  title: string;
  description: string;
}

export interface SiteContent {
  siteTitle: string;
  motto: string;
  heroBreadcrumb: string;
  heroSlides: HeroSlide[];
  about: {
    kicker: string;
    title: string;
    description: string;
    vision: string;
    established: string;
    imageUrl: string;
    pillars: AboutPillar[];
  };
  whatWeDo: {
    kicker: string;
    title: string;
    subtitle: string;
    programs: ProgramItem[];
  };
  whereWeWork: {
    kicker: string;
    title: string;
    description: string;
    imageUrl: string;
    regions: string[];
  };
  contact: {
    kicker: string;
    title: string;
    description: string;
    address: string;
    phone: string;
    whatsapp: string;
    email: string;
    hours: string;
    bkashMerchant: string;
    nagadMerchant: string;
    rocketMerchant?: string;
    bankDetails?: string;
    banglaQrMerchant?: string;
    banglaQrImageUrl?: string;
  };
}

export const DEFAULT_SITE_CONTENT: SiteContent = {
  siteTitle: 'সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প',
  motto: 'নতুন দিনের স্বপ্ন, আপনার পাশে আমরা',
  heroBreadcrumb: 'সূর্যোদয় বাংলাদেশ  >  সামাজিক উন্নয়ন  >  ক্ষুদ্রঋণ ও আর্থিক অন্তর্ভুক্তি',
  heroSlides: [
    {
      id: 'slide-1',
      title: 'নদীর বুকে নতুন ভোর, প্রান্তিক মানুষের পাশে সূর্যোদয়',
      subtitle:
        'প্রত্যন্ত গ্রাম ও নদীতীরবর্তী জনপদের শ্রমজীবী মানুষের আর্থসামাজিক স্বাবলম্বিতার জন্য সহজ শর্তে ও মানবিক তত্ত্বাবধানে ক্ষুদ্রঋণ সেবা।',
      location: 'গ্রামীণ জনপদ ও নদীতীরবর্তী কর্মসূচি',
      imageUrl: '/src/assets/images/hero_river_sunrise_1795848878983.jpg',
    },
    {
      id: 'slide-2',
      title: 'সবুজ ধানক্ষেত ও মাঠ পর্যায়ে সরাসরি ঋণ ও কিস্তি সেবা',
      subtitle:
        'কৃষি, ফসল উৎপাদন ও গ্রামীণ সরবরাহ শৃঙ্খলকে শক্তিশালী করতে আমাদের মাঠ কর্মকর্তারা পৌঁছে যান সরাসরি প্রান্তিক মানুষের দোরগোড়ায়।',
      location: 'কৃষি ও প্রান্তিক জনগোষ্ঠী সহায়তা',
      imageUrl: '/src/assets/images/hero_paddy_field_1795848879257.jpg',
    },
    {
      id: 'slide-3',
      title: 'গ্রামীণ নারী উদ্যোক্তা ও কুটির শিল্পের বিকাশে পুঁজি সহায়তা',
      subtitle:
        'দর্জি কাজ, হস্তশিল্প এবং ক্ষুদ্র পারিবারিক উদ্যোগ গড়ে তুলে গ্রামীণ নারীদের অর্থনৈতিক ক্ষমতায়ন ও সম্মানজনক কর্মসংস্থান।',
      location: 'নারী উদ্যোক্তা উন্নয়ন কর্মসূচি',
      imageUrl: '/src/assets/images/hero_rural_entrepreneurs_1795848879747.jpg',
    },
    {
      id: 'slide-4',
      title: 'সোনালী ফসল, সবজি চাষ ও ক্ষুদ্র খামারিদের নির্ভরযোগ্য মূলধন',
      subtitle:
        'স্বল্প সময়ের প্রক্রিয়াকরণ, ডিজিটাল কিস্তি ট্র্যাকিং এবং প্রতিটি লেনদেনের তাৎক্ষণিক রসিদ—যাতে প্রতিটি টাকা থাকে শতভাগ স্বচ্ছ।',
      location: 'টেকসই কৃষি ও ক্ষুদ্র ব্যবসা তহবিল',
      imageUrl: '/src/assets/images/hero_village_market_farmer_1795848880157.jpg',
    },
  ],
  about: {
    kicker: 'আমরা কারা',
    title: 'ঐক্যের পথে বন্ধুর সাথে — প্রান্তিক মানুষের অর্থনৈতিক মুক্তির বিশ্বস্ত প্রতিষ্ঠান',
    description:
      'জানুয়ারি ২০২৫ সালে পাঁচজন নিবেদিতপ্রাণ উদ্যোক্তার সম্মিলিত পুঁজি নিয়ে সূর্যোদয় ক্ষুদ্রঋণ প্রকল্পের যাত্রা শুরু হয়। আমাদের লক্ষ্য হলো প্রচলিত জটিল ব্যাংকিং ব্যবস্থার বাইরে থাকা ক্ষুদ্র ব্যবসায়ী, কৃষক ও শ্রমজীবী পরিবারগুলোর কাছে স্বচ্ছ, সহজ ও ডিজিটাল হিসাবভিত্তিক ক্ষুদ্রঋণ পৌঁছে দেওয়া।',
    vision:
      'একটি দারিদ্র্যমুক্ত, স্বাবলম্বী গ্রামীণ ও প্রান্তিক সমাজ গড়ে তোলা—যেখানে প্রতিটি কর্মঠ মানুষ ন্যায্য পুঁজি ও আধুনিক আর্থিক সেবার মাধ্যমে নিজের ভাগ্য বদলাতে পারবেন।',
    established: 'জানুয়ারি ২০২৫',
    imageUrl: '/src/assets/images/hero_river_sunrise_1795848878983.jpg',
    pillars: [
      {
        title: 'শতভাগ স্বচ্ছ ডিজিটাল হিসাব',
        description: 'প্রতিটি ঋণ ও কিস্তি অনলাইনে সংরক্ষিত থাকে; সদস্য যেকোনো সময় নিজের বকেয়া ও রসিদ যাচাই করতে পারেন।',
      },
      {
        title: 'বিনা জামানতে দ্রুত অনুমোদন',
        description: 'ক্ষুদ্র ব্যবসা ও কৃষি খাতের প্রকৃত উদ্যোক্তাদের যাচাই সাপেক্ষে দ্রুততম সময়ে মূলধন প্রদান করা হয়।',
      },
      {
        title: 'সম্মিলিত মানবিক তত্ত্বাবধান',
        description: 'সদস্যের আয় বৃদ্ধি ও ব্যবসা পরিচালনায় আমাদের মাঠ কর্মকর্তারা নিয়মিত পরামর্শ ও সহায়তা প্রদান করেন।',
      },
    ],
  },
  whatWeDo: {
    kicker: 'আমরা যা করি',
    title: 'সম্মিলিত উন্নয়ন ও আর্থিক অন্তর্ভুক্তির মূল কর্মসূচি',
    subtitle: 'প্রান্তিক উদ্যোক্তা, কৃষি খাত এবং পরিবারের স্থায়ী আয় বৃদ্ধিতে আমাদের চারটি সমন্বিত সেবা',
    programs: [
      {
        code: '01',
        title: 'ক্ষুদ্র ব্যবসা ও দোকান মূলধন ঋণ',
        summary:
          'মুদি দোকান, কাঁচামাল ব্যবসা, পোশাক, হকার ও স্থানীয় ক্ষুদ্র ব্যবসায়ীদের চলতি মূলধন বাড়াতে ১২ মাসের সহজ মাসিক কিস্তির ঋণ।',
        highlight: '৳১০,০০০ থেকে ৳১,০০,০০০+ পর্যন্ত পুঁজি',
        imageUrl: '/src/assets/images/hero_paddy_field_1795848879257.jpg',
      },
      {
        code: '02',
        title: 'নারী উদ্যোক্তা ও কুটির শিল্প সহায়তা',
        summary:
          'সেলাই, বুটিক, হস্তশিল্প ও গৃহভিত্তিক খাদ্য প্রক্রিয়াকরণে যুক্ত নারীদের স্বনির্ভর করতে বিশেষ অগ্রাধিকারভিত্তিক ক্ষুদ্রঋণ ও প্রশিক্ষণ দিকনির্দেশনা।',
        highlight: 'স্বনির্ভর নারী ও পরিবার উন্নয়ন',
        imageUrl: '/src/assets/images/hero_rural_entrepreneurs_1795848879747.jpg',
      },
      {
        code: '03',
        title: 'কৃষি, সবজি চাষ ও গবাদিপশু খামার ঋণ',
        summary:
          'মৌসুমি ধান, সবজি চাষ, পোল্ট্রি ও মৎস্য খামারিদের সার, বীজ ও খাদ্য ক্রয়ের জন্য ফসল-উপযোগী কিস্তি সুবিধা।',
        highlight: 'মৌসুমি কিস্তি ও নমনীয় পরিশোধ',
        imageUrl: '/src/assets/images/hero_village_market_farmer_1795848880157.jpg',
      },
      {
        code: '04',
        title: 'ডিজিটাল কিস্তি ও তাৎক্ষণিক অনলাইন পেমেন্ট',
        summary:
          'বিকাশ, নগদ, রকেট ও ব্যাংকের মাধ্যমে ঘরে বসে কিস্তি পরিশোধ, তাৎক্ষণিক ডিজিটাল রসিদ এবং হোয়াটসঅ্যাপ নোটিফিকেশন।',
        highlight: 'সদস্য পোর্টাল ও SMS/WhatsApp আপডেট',
        imageUrl: '/src/assets/images/hero_river_sunrise_1795848878983.jpg',
      },
    ],
  },
  whereWeWork: {
    kicker: 'আমরা যেখানে কাজ করি',
    title: 'বন্দর ও নারায়ণগঞ্জ থেকে প্রান্তিক জনপদে বিস্তৃত কার্যক্রম',
    description:
      'নারায়ণগঞ্জের বন্দর উপজেলা, মদনগঞ্জ, নবীগঞ্জ, সোনাকান্দা ও শীতলক্ষ্যা নদীতীরবর্তী এলাকা থেকে শুরু করে নিকটবর্তী গ্রামীণ বাজার, কৃষিজমি ও ক্ষুদ্র ব্যবসায়ীদের মাঝে সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প সক্রিয়ভাবে কাজ করছে।',
    imageUrl: '/src/assets/images/hero_paddy_field_1795848879257.jpg',
    regions: [
      'বন্দর বাজার, মদনগঞ্জ ও নবীগঞ্জ অঞ্চল',
      'সোনাকান্দা, কলাগাছিয়া ও ফরাজীকান্দা এলাকা',
      'ধামগড়, মুছাপুর ও বন্দর শিল্পাঞ্চল',
      'শীতলক্ষ্যা তীরবর্তী কৃষি, সবজি খামার ও গ্রামীণ বাজার',
    ],
  },
  contact: {
    kicker: 'যোগাযোগ',
    title: 'আপনার যেকোনো প্রশ্ন বা ঋণ সেবার জন্য যোগাযোগ করুন',
    description: 'নতুন সদস্য নিবন্ধন, ঋণ আবেদন কিংবা কিস্তি সংক্রান্ত তথ্যের জন্য সরাসরি অফিস সময়ে আমাদের সাথে যোগাযোগ করুন অথবা বার্তা পাঠান।',
    address: 'বন্দর, নারায়ণগঞ্জ-১৪০০, বাংলাদেশ',
    phone: '01700-000000',
    whatsapp: '01700-000000',
    email: 'info@surjodoy.org',
    hours: 'শনিবার – বৃহস্পতিবার · সকাল ৯:০০ – বিকাল ৫:০০',
    bkashMerchant: '01700-000000',
    nagadMerchant: '01700-000000',
    rocketMerchant: '01700-000000-5',
    bankDetails: 'সোনালী ব্যাংক · বন্দর শাখা · হিসাব: 4401201029384',
    banglaQrMerchant: 'SURJODOY-BD-1400',
    banglaQrImageUrl: '',
  },
};
