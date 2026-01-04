import { describe, it, expect, beforeEach } from 'vitest';

// Mock types
interface Account {
  address: string;
  balance: number;
}

interface ContractResponse {
  result: string;
  events: any[];
}

// Mock Chain implementation
class MockChain {
  private state: Map<string, any> = new Map();
  private accounts: Account[];
  
  constructor(accounts: Account[]) {
    this.accounts = accounts;
    this.state.set('content-nonce', 0);
    this.state.set('institution-nonce', 0);
    this.state.set('platform-fee', 5);
    this.state.set('contents', new Map());
    this.state.set('licenses', new Map());
    this.state.set('creators', new Map());
    this.state.set('institutions', new Map());
    this.state.set('bulk-licenses', new Map());
    this.state.set('enrollments', new Map());
    this.state.set('reviews', new Map());
    this.state.set('progress', new Map());
  }

  callReadOnly(contract: string, method: string, args: any[], sender: string): ContractResponse {
    const contents = this.state.get('contents');
    const licenses = this.state.get('licenses');
    const creators = this.state.get('creators');
    const institutions = this.state.get('institutions');
    const progress = this.state.get('progress');
    
    if (method === 'get-content') {
      const contentId = args[0];
      return { 
        result: contents.has(contentId) ? `(some ${JSON.stringify(contents.get(contentId))})` : 'none',
        events: []
      };
    }
    
    if (method === 'get-license') {
      const [student, contentId] = args;
      const key = `${student}-${contentId}`;
      return {
        result: licenses.has(key) ? `(some ${JSON.stringify(licenses.get(key))})` : 'none',
        events: []
      };
    }
    
    if (method === 'get-creator') {
      const creator = args[0];
      return {
        result: creators.has(creator) ? `(some ${JSON.stringify(creators.get(creator))})` : 'none',
        events: []
      };
    }
    
    if (method === 'get-institution') {
      const instId = args[0];
      return {
        result: institutions.has(instId) ? `(some ${JSON.stringify(institutions.get(instId))})` : 'none',
        events: []
      };
    }
    
    if (method === 'check-access') {
      const [student, contentId, timestamp] = args;
      const key = `${student}-${contentId}`;
      const license = licenses.get(key);
      const hasAccess = license && license.active && timestamp <= license.expiryTimestamp;
      return { result: `(ok ${hasAccess})`, events: [] };
    }
    
    if (method === 'get-progress') {
      const [student, contentId] = args;
      const key = `${student}-${contentId}`;
      return {
        result: progress.has(key) ? `(some ${JSON.stringify(progress.get(key))})` : 'none',
        events: []
      };
    }
    
    if (method === 'get-total-content') {
      return { result: `(ok u${this.state.get('content-nonce')})`, events: [] };
    }
    
    if (method === 'get-platform-fee') {
      return { result: `(ok u${this.state.get('platform-fee')})`, events: [] };
    }
    
    return { result: 'none', events: [] };
  }

  callPublic(contract: string, method: string, args: any[], sender: string): ContractResponse {
    const contents = this.state.get('contents');
    const licenses = this.state.get('licenses');
    const creators = this.state.get('creators');
    const institutions = this.state.get('institutions');
    const bulkLicenses = this.state.get('bulk-licenses');
    const enrollments = this.state.get('enrollments');
    const reviews = this.state.get('reviews');
    const progress = this.state.get('progress');
    
    if (method === 'register-creator') {
      const [displayName] = args;
      if (creators.has(sender)) {
        return { result: '(err u102)', events: [] };
      }
      creators.set(sender, {
        displayName,
        verified: false,
        totalContent: 0,
        totalEarnings: 0,
        ratingSum: 0,
        ratingCount: 0
      });
      return { result: '(ok true)', events: [] };
    }
    
    if (method === 'create-content') {
      const [title, type, desc, priceM, priceS, priceY, hash, level, category] = args;
      if (!creators.has(sender)) {
        return { result: '(err u101)', events: [] };
      }
      const contentId = this.state.get('content-nonce') + 1;
      contents.set(contentId, {
        creator: sender,
        title,
        contentType: type,
        description: desc,
        priceMonthly: priceM,
        priceSemester: priceS,
        priceYearly: priceY,
        totalLicensesSold: 0,
        totalRevenue: 0,
        active: true,
        contentHash: hash,
        difficultyLevel: level,
        category
      });
      this.state.set('content-nonce', contentId);
      const creator = creators.get(sender);
      creator.totalContent += 1;
      return { result: `(ok u${contentId})`, events: [] };
    }
    
    if (method === 'purchase-license') {
      const [contentId, licenseType, timestamp] = args;
      const content = contents.get(contentId);
      if (!content || !content.active) {
        return { result: '(err u107)', events: [] };
      }
      
      let price = 0;
      let duration = 0;
      if (licenseType === 'monthly') {
        price = content.priceMonthly;
        duration = 2592000; // 30 days
      } else if (licenseType === 'semester') {
        price = content.priceSemester;
        duration = 15552000; // 180 days
      } else if (licenseType === 'yearly') {
        price = content.priceYearly;
        duration = 31536000; // 365 days
      }
      
      const key = `${sender}-${contentId}`;
      licenses.set(key, {
        purchaseTimestamp: timestamp,
        expiryTimestamp: timestamp + duration,
        licenseType,
        amountPaid: price,
        active: true,
        accessCount: 0,
        lastAccess: timestamp
      });
      
      content.totalLicensesSold += 1;
      content.totalRevenue += price;
      
      const creator = creators.get(content.creator);
      const platformFee = Math.floor((price * this.state.get('platform-fee')) / 100);
      creator.totalEarnings += (price - platformFee);
      
      return { result: '(ok true)', events: [] };
    }
    
    if (method === 'verify-access') {
      const [contentId, timestamp] = args;
      const key = `${sender}-${contentId}`;
      const license = licenses.get(key);
      
      if (!license) {
        return { result: '(err u101)', events: [] };
      }
      if (!license.active || timestamp > license.expiryTimestamp) {
        return { result: '(err u106)', events: [] };
      }
      
      license.accessCount += 1;
      license.lastAccess = timestamp;
      return { result: '(ok true)', events: [] };
    }
    
    if (method === 'register-institution') {
      const [name] = args;
      const instId = this.state.get('institution-nonce') + 1;
      institutions.set(instId, {
        admin: sender,
        name,
        verified: false,
        totalStudents: 0,
        bulkDiscount: 10,
        active: true
      });
      this.state.set('institution-nonce', instId);
      return { result: `(ok u${instId})`, events: [] };
    }
    
    if (method === 'purchase-bulk-license') {
      const [instId, contentId, seats, durationType, timestamp] = args;
      const institution = institutions.get(instId);
      const content = contents.get(contentId);
      
      if (!institution || institution.admin !== sender) {
        return { result: '(err u104)', events: [] };
      }
      if (!content) {
        return { result: '(err u101)', events: [] };
      }
      
      const basePrice = durationType === 'semester' ? content.priceSemester : content.priceYearly;
      const discount = institution.bulkDiscount;
      const pricePerSeat = basePrice - Math.floor((basePrice * discount) / 100);
      const duration = durationType === 'semester' ? 15552000 : 31536000;
      
      const key = `${instId}-${contentId}`;
      bulkLicenses.set(key, {
        seatsPurchased: seats,
        seatsUsed: 0,
        purchaseTimestamp: timestamp,
        expiryTimestamp: timestamp + duration,
        pricePerSeat,
        active: true
      });
      
      return { result: '(ok true)', events: [] };
    }
    
    if (method === 'enroll-student') {
      const [student, instId, timestamp] = args;
      const institution = institutions.get(instId);
      
      if (!institution || institution.admin !== sender) {
        return { result: '(err u104)', events: [] };
      }
      
      const key = `${student}-${instId}`;
      enrollments.set(key, {
        enrollmentTimestamp: timestamp,
        verified: true,
        active: true
      });
      institution.totalStudents += 1;
      return { result: '(ok true)', events: [] };
    }
    
    if (method === 'grant-institutional-access') {
      const [student, instId, contentId, timestamp] = args;
      const institution = institutions.get(instId);
      const bulkKey = `${instId}-${contentId}`;
      const bulkLicense = bulkLicenses.get(bulkKey);
      const enrollKey = `${student}-${instId}`;
      const enrollment = enrollments.get(enrollKey);
      
      if (!institution || institution.admin !== sender) {
        return { result: '(err u104)', events: [] };
      }
      if (!bulkLicense || bulkLicense.seatsUsed >= bulkLicense.seatsPurchased) {
        return { result: '(err u103)', events: [] };
      }
      if (!enrollment || !enrollment.verified) {
        return { result: '(err u109)', events: [] };
      }
      
      const licenseKey = `${student}-${contentId}`;
      licenses.set(licenseKey, {
        purchaseTimestamp: timestamp,
        expiryTimestamp: bulkLicense.expiryTimestamp,
        licenseType: 'institutional',
        amountPaid: 0,
        active: true,
        accessCount: 0,
        lastAccess: timestamp
      });
      
      bulkLicense.seatsUsed += 1;
      return { result: '(ok true)', events: [] };
    }
    
    if (method === 'submit-review') {
      const [contentId, rating, reviewText, timestamp] = args;
      const licenseKey = `${sender}-${contentId}`;
      const license = licenses.get(licenseKey);
      const content = contents.get(contentId);
      
      if (!license || !license.active) {
        return { result: '(err u104)', events: [] };
      }
      if (rating < 1 || rating > 5) {
        return { result: '(err u105)', events: [] };
      }
      
      const reviewKey = `${contentId}-${sender}`;
      reviews.set(reviewKey, {
        rating,
        reviewText,
        timestamp,
        helpfulCount: 0
      });
      
      const creator = creators.get(content.creator);
      creator.ratingSum += rating;
      creator.ratingCount += 1;
      
      return { result: '(ok true)', events: [] };
    }
    
    if (method === 'update-progress') {
      const [contentId, completionPct, lastPos, timestamp] = args;
      const licenseKey = `${sender}-${contentId}`;
      const license = licenses.get(licenseKey);
      
      if (!license || !license.active) {
        return { result: '(err u106)', events: [] };
      }
      if (completionPct > 100) {
        return { result: '(err u105)', events: [] };
      }
      
      const progressKey = `${sender}-${contentId}`;
      progress.set(progressKey, {
        completionPercentage: completionPct,
        lastPosition: lastPos,
        completed: completionPct === 100,
        completionTimestamp: completionPct === 100 ? timestamp : 0,
        certificateIssued: false
      });
      
      return { result: '(ok true)', events: [] };
    }
    
    if (method === 'issue-certificate') {
      const [student, contentId] = args;
      const content = contents.get(contentId);
      const progressKey = `${student}-${contentId}`;
      const studentProgress = progress.get(progressKey);
      
      if (!content || content.creator !== sender) {
        return { result: '(err u104)', events: [] };
      }
      if (!studentProgress || !studentProgress.completed) {
        return { result: '(err u104)', events: [] };
      }
      
      studentProgress.certificateIssued = true;
      return { result: '(ok true)', events: [] };
    }
    
    return { result: '(err u100)', events: [] };
  }
}

describe('EduLicense - Educational Content Licensing', () => {
  let chain: MockChain;
  let deployer: Account;
  let creator: Account;
  let student: Account;
  let institution: Account;
  const currentTime = 1704398400; // Jan 4, 2026 timestamp

  beforeEach(() => {
    deployer = { address: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM', balance: 1000000 };
    creator = { address: 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5', balance: 1000000 };
    student = { address: 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG', balance: 1000000 };
    institution = { address: 'ST2JHG361ZXG51QTKY2NQCVBPPRRE2KZB1HR05NNC', balance: 1000000 };
    
    chain = new MockChain([deployer, creator, student, institution]);
  });

  describe('Creator Registration & Content Creation', () => {
    it('should register a creator successfully', () => {
      const response = chain.callPublic(
        'edulicense',
        'register-creator',
        ['Dr. Smith'],
        creator.address
      );
      
      expect(response.result).toBe('(ok true)');
      
      const creatorData = chain.callReadOnly('edulicense', 'get-creator', [creator.address], creator.address);
      expect(creatorData.result).toContain('Dr. Smith');
    });

    it('should prevent duplicate creator registration', () => {
      chain.callPublic('edulicense', 'register-creator', ['Dr. Smith'], creator.address);
      const duplicate = chain.callPublic('edulicense', 'register-creator', ['Dr. Smith'], creator.address);
      
      expect(duplicate.result).toBe('(err u102)');
    });

    it('should create educational content', () => {
      chain.callPublic('edulicense', 'register-creator', ['Dr. Smith'], creator.address);
      
      const response = chain.callPublic(
        'edulicense',
        'create-content',
        [
          'Introduction to Blockchain',
          'course',
          'Learn blockchain fundamentals',
          50000, // monthly
          120000, // semester
          200000, // yearly
          'QmX...hash',
          'beginner',
          'Technology'
        ],
        creator.address
      );
      
      expect(response.result).toBe('(ok u1)');
      
      const content = chain.callReadOnly('edulicense', 'get-content', [1], creator.address);
      expect(content.result).toContain('Introduction to Blockchain');
    });

    it('should track total content created', () => {
      chain.callPublic('edulicense', 'register-creator', ['Dr. Smith'], creator.address);
      chain.callPublic('edulicense', 'create-content', 
        ['Course 1', 'course', 'Description', 50000, 120000, 200000, 'hash1', 'beginner', 'Tech'],
        creator.address);
      chain.callPublic('edulicense', 'create-content',
        ['Course 2', 'course', 'Description', 60000, 130000, 210000, 'hash2', 'intermediate', 'Tech'],
        creator.address);
      
      const total = chain.callReadOnly('edulicense', 'get-total-content', [], deployer.address);
      expect(total.result).toBe('(ok u2)');
    });
  });

  describe('Student Licensing', () => {
    beforeEach(() => {
      chain.callPublic('edulicense', 'register-creator', ['Dr. Smith'], creator.address);
      chain.callPublic('edulicense', 'create-content',
        ['Blockchain 101', 'course', 'Intro course', 50000, 120000, 200000, 'hash', 'beginner', 'Tech'],
        creator.address);
    });

    it('should purchase monthly license', () => {
      const response = chain.callPublic(
        'edulicense',
        'purchase-license',
        [1, 'monthly', currentTime],
        student.address
      );
      
      expect(response.result).toBe('(ok true)');
      
      const license = chain.callReadOnly('edulicense', 'get-license', [student.address, 1], student.address);
      expect(license.result).toContain('monthly');
    });

    it('should calculate correct expiry for semester license', () => {
      chain.callPublic('edulicense', 'purchase-license', [1, 'semester', currentTime], student.address);
      
      const hasAccess = chain.callReadOnly('edulicense', 'check-access',
        [student.address, 1, currentTime + 100000], student.address);
      expect(hasAccess.result).toBe('(ok true)');
    });

    it('should deny access after license expiry', () => {
      chain.callPublic('edulicense', 'purchase-license', [1, 'monthly', currentTime], student.address);
      
      const expiredTime = currentTime + 2592001; // just past 30 days
      const hasAccess = chain.callReadOnly('edulicense', 'check-access',
        [student.address, 1, expiredTime], student.address);
      expect(hasAccess.result).toBe('(ok false)');
    });

    it('should verify and track access', () => {
      chain.callPublic('edulicense', 'purchase-license', [1, 'yearly', currentTime], student.address);
      
      const verify = chain.callPublic('edulicense', 'verify-access', [1, currentTime + 1000], student.address);
      expect(verify.result).toBe('(ok true)');
    });

    it('should update content revenue on purchase', () => {
      chain.callPublic('edulicense', 'purchase-license', [1, 'monthly', currentTime], student.address);
      
      const content = chain.callReadOnly('edulicense', 'get-content', [1], creator.address);
      expect(content.result).toContain('"totalLicensesSold":1');
    });
  });

  describe('Institutional Licensing', () => {
    beforeEach(() => {
      chain.callPublic('edulicense', 'register-creator', ['Dr. Smith'], creator.address);
      chain.callPublic('edulicense', 'create-content',
        ['Enterprise Course', 'course', 'For institutions', 50000, 120000, 200000, 'hash', 'advanced', 'Business'],
        creator.address);
    });

    it('should register institution', () => {
      const response = chain.callPublic(
        'edulicense',
        'register-institution',
        ['Harvard University'],
        institution.address
      );
      
      expect(response.result).toBe('(ok u1)');
      
      const inst = chain.callReadOnly('edulicense', 'get-institution', [1], institution.address);
      expect(inst.result).toContain('Harvard University');
    });

    it('should purchase bulk licenses', () => {
      chain.callPublic('edulicense', 'register-institution', ['MIT'], institution.address);
      
      const response = chain.callPublic(
        'edulicense',
        'purchase-bulk-license',
        [1, 1, 100, 'semester', currentTime],
        institution.address
      );
      
      expect(response.result).toBe('(ok true)');
    });

    it('should enroll students in institution', () => {
      chain.callPublic('edulicense', 'register-institution', ['Stanford'], institution.address);
      
      const response = chain.callPublic(
        'edulicense',
        'enroll-student',
        [student.address, 1, currentTime],
        institution.address
      );
      
      expect(response.result).toBe('(ok true)');
    });

    it('should grant institutional access to enrolled students', () => {
      chain.callPublic('edulicense', 'register-institution', ['Yale'], institution.address);
      chain.callPublic('edulicense', 'purchase-bulk-license', [1, 1, 50, 'yearly', currentTime], institution.address);
      chain.callPublic('edulicense', 'enroll-student', [student.address, 1, currentTime], institution.address);
      
      const response = chain.callPublic(
        'edulicense',
        'grant-institutional-access',
        [student.address, 1, 1, currentTime],
        institution.address
      );
      
      expect(response.result).toBe('(ok true)');
      
      const hasAccess = chain.callReadOnly('edulicense', 'check-access',
        [student.address, 1, currentTime + 1000], student.address);
      expect(hasAccess.result).toBe('(ok true)');
    });

    it('should enforce seat limits on bulk licenses', () => {
      chain.callPublic('edulicense', 'register-institution', ['Small School'], institution.address);
      chain.callPublic('edulicense', 'purchase-bulk-license', [1, 1, 2, 'semester', currentTime], institution.address);
      chain.callPublic('edulicense', 'enroll-student', [student.address, 1, currentTime], institution.address);
      chain.callPublic('edulicense', 'enroll-student', [creator.address, 1, currentTime], institution.address);
      
      // Use both seats
      chain.callPublic('edulicense', 'grant-institutional-access', [student.address, 1, 1, currentTime], institution.address);
      chain.callPublic('edulicense', 'grant-institutional-access', [creator.address, 1, 1, currentTime], institution.address);
      
      // Try to grant third seat - should fail
      const thirdAccess = chain.callPublic(
        'edulicense',
        'grant-institutional-access',
        [deployer.address, 1, 1, currentTime],
        institution.address
      );
      
      expect(thirdAccess.result).toBe('(err u103)');
    });
  });

  describe('Reviews & Progress Tracking', () => {
    beforeEach(() => {
      chain.callPublic('edulicense', 'register-creator', ['Professor'], creator.address);
      chain.callPublic('edulicense', 'create-content',
        ['Advanced Topics', 'course', 'Deep dive', 80000, 180000, 300000, 'hash', 'expert', 'Science'],
        creator.address);
      chain.callPublic('edulicense', 'purchase-license', [1, 'yearly', currentTime], student.address);
    });

    it('should allow students to submit reviews', () => {
      const response = chain.callPublic(
        'edulicense',
        'submit-review',
        [1, 5, 'Excellent course!', currentTime + 100],
        student.address
      );
      
      expect(response.result).toBe('(ok true)');
    });

    it('should enforce rating range validation', () => {
      const invalidRating = chain.callPublic(
        'edulicense',
        'submit-review',
        [1, 6, 'Too high', currentTime],
        student.address
      );
      
      expect(invalidRating.result).toBe('(err u105)');
    });

    it('should track student progress', () => {
      const response = chain.callPublic(
        'edulicense',
        'update-progress',
        [1, 45, 'module-3-lesson-2', currentTime + 500],
        student.address
      );
      
      expect(response.result).toBe('(ok true)');
      
      const progress = chain.callReadOnly('edulicense', 'get-progress', [student.address, 1], student.address);
      expect(progress.result).toContain('"completionPercentage":45');
    });

    it('should mark course as completed at 100%', () => {
      chain.callPublic('edulicense', 'update-progress', [1, 100, 'completed', currentTime + 1000], student.address);
      
      const progress = chain.callReadOnly('edulicense', 'get-progress', [student.address, 1], student.address);
      expect(progress.result).toContain('"completed":true');
    });

    it('should allow creator to issue certificates', () => {
      chain.callPublic('edulicense', 'update-progress', [1, 100, 'final', currentTime + 2000], student.address);
      
      const response = chain.callPublic(
        'edulicense',
        'issue-certificate',
        [student.address, 1],
        creator.address
      );
      
      expect(response.result).toBe('(ok true)');
    });
  });

  describe('Platform Economics', () => {
    it('should track platform fee percentage', () => {
      const fee = chain.callReadOnly('edulicense', 'get-platform-fee', [], deployer.address);
      expect(fee.result).toBe('(ok u5)');
    });

    it('should distribute revenue correctly', () => {
      chain.callPublic('edulicense', 'register-creator', ['Teacher'], creator.address);
      chain.callPublic('edulicense', 'create-content',
        ['Course', 'course', 'Desc', 100000, 200000, 350000, 'h', 'med', 'Cat'],
        creator.address);
      
      chain.callPublic('edulicense', 'purchase-license', [1, 'monthly', currentTime], student.address);
      
      const creatorData = chain.callReadOnly('edulicense', 'get-creator', [creator.address], creator.address);
      // Creator should receive 95% (100000 - 5% fee = 95000)
      expect(creatorData.result).toContain('"totalEarnings":95000');
    });
  });
});