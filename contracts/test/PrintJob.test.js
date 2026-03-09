const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

// ── Helpers ───────────────────────────────────────────────────────────────────

const FIVE_MINUTES = 5 * 60;
const ONE_HOUR = 60 * 60;

/** Build a dummy set of key fragments (RSA-encrypted Shamir shares in practice) */
function makeFragments(count = 3) {
  return Array.from({ length: count }, (_, i) =>
    ethers.toUtf8Bytes(`encrypted-shamir-share-${i + 1}`)
  );
}

// ── Test suite ────────────────────────────────────────────────────────────────

describe("PrintRegistry", function () {
  let registry;
  let owner, shopA, shopB, stranger;

  beforeEach(async function () {
    [owner, shopA, shopB, stranger] = await ethers.getSigners();
    const PrintRegistry = await ethers.getContractFactory("PrintRegistry");
    registry = await PrintRegistry.deploy();
  });

  // ── Registration ────────────────────────────────────────────────────────────

  describe("registerShop()", function () {
    it("allows a shop to self-register", async function () {
      await expect(
        registry.connect(shopA).registerShop("QuickPrint", "Pune, India")
      )
        .to.emit(registry, "ShopRegistered")
        .withArgs(shopA.address, "QuickPrint", "Pune, India");

      expect(await registry.isRegistered(shopA.address)).to.be.true;
    });

    it("stores shop details correctly", async function () {
      await registry.connect(shopA).registerShop("QuickPrint", "Pune, India");
      const shop = await registry.getShop(shopA.address);
      expect(shop.name).to.equal("QuickPrint");
      expect(shop.location).to.equal("Pune, India");
      expect(shop.wallet).to.equal(shopA.address);
      expect(shop.active).to.be.true;
    });

    it("reverts if name is empty", async function () {
      await expect(
        registry.connect(shopA).registerShop("", "Pune")
      ).to.be.revertedWith("PrintRegistry: name required");
    });

    it("reverts if location is empty", async function () {
      await expect(
        registry.connect(shopA).registerShop("QuickPrint", "")
      ).to.be.revertedWith("PrintRegistry: location required");
    });

    it("reverts if the shop is already registered", async function () {
      await registry.connect(shopA).registerShop("QuickPrint", "Pune");
      await expect(
        registry.connect(shopA).registerShop("QuickPrint2", "Mumbai")
      ).to.be.revertedWith("PrintRegistry: already registered");
    });
  });

  // ── Deregistration ──────────────────────────────────────────────────────────

  describe("deregisterShop()", function () {
    beforeEach(async function () {
      await registry.connect(shopA).registerShop("QuickPrint", "Pune");
    });

    it("allows a shop to deregister itself", async function () {
      await expect(registry.connect(shopA).deregisterShop(shopA.address))
        .to.emit(registry, "ShopDeregistered")
        .withArgs(shopA.address);

      expect(await registry.isRegistered(shopA.address)).to.be.false;
    });

    it("allows the contract owner to deregister any shop", async function () {
      await registry.connect(owner).deregisterShop(shopA.address);
      expect(await registry.isRegistered(shopA.address)).to.be.false;
    });

    it("reverts if a stranger tries to deregister another shop", async function () {
      await expect(
        registry.connect(stranger).deregisterShop(shopA.address)
      ).to.be.revertedWith("PrintRegistry: unauthorized");
    });

    it("reverts if shop is not registered", async function () {
      await expect(
        registry.connect(owner).deregisterShop(stranger.address)
      ).to.be.revertedWith("PrintRegistry: shop not registered");
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("PrintJob", function () {
  let registry, printJob;
  let owner, printer, stranger, secondPrinter;

  const VALID_CID = "QmXyz1234567890abcdefghijklmnopqrstuvwxyz";

  beforeEach(async function () {
    [owner, printer, stranger, secondPrinter] = await ethers.getSigners();

    const PrintRegistry = await ethers.getContractFactory("PrintRegistry");
    registry = await PrintRegistry.deploy();

    const PrintJob = await ethers.getContractFactory("PrintJob");
    printJob = await PrintJob.deploy(await registry.getAddress());

    // Register the default printer
    await registry.connect(printer).registerShop("TestShop", "Mumbai");
  });

  // ── createJob() ─────────────────────────────────────────────────────────────

  describe("createJob()", function () {
    it("creates a job with valid parameters and emits JobCreated", async function () {
      const fragments = makeFragments(3);
      const tx = await printJob
        .connect(owner)
        .createJob(VALID_CID, fragments, 2, printer.address, ONE_HOUR);

      await expect(tx)
        .to.emit(printJob, "JobCreated")
        .withArgs(0, owner.address, printer.address, VALID_CID, (v) => v > 0n);

      expect(await printJob.jobCount()).to.equal(1);
    });

    it("stores job fields correctly", async function () {
      const fragments = makeFragments(5);
      await printJob
        .connect(owner)
        .createJob(VALID_CID, fragments, 3, printer.address, ONE_HOUR);

      const job = await printJob.getJob(0);
      expect(job.id).to.equal(0);
      expect(job.jobOwner).to.equal(owner.address);
      expect(job.printer).to.equal(printer.address);
      expect(job.ipfsCID).to.equal(VALID_CID);
      expect(job.threshold).to.equal(3);
      expect(job.fragmentCount).to.equal(5);
      expect(job.status).to.equal(0); // PENDING
    });

    it("reverts if CID is empty", async function () {
      await expect(
        printJob
          .connect(owner)
          .createJob("", makeFragments(3), 2, printer.address, ONE_HOUR)
      ).to.be.revertedWith("PrintJob: CID required");
    });

    it("reverts if fewer than 2 fragments", async function () {
      await expect(
        printJob
          .connect(owner)
          .createJob(VALID_CID, makeFragments(1), 1, printer.address, ONE_HOUR)
      ).to.be.revertedWith("PrintJob: fragments must be 2-10");
    });

    it("reverts if more than 10 fragments", async function () {
      await expect(
        printJob
          .connect(owner)
          .createJob(VALID_CID, makeFragments(11), 5, printer.address, ONE_HOUR)
      ).to.be.revertedWith("PrintJob: fragments must be 2-10");
    });

    it("reverts if threshold is less than 2", async function () {
      await expect(
        printJob
          .connect(owner)
          .createJob(VALID_CID, makeFragments(3), 1, printer.address, ONE_HOUR)
      ).to.be.revertedWith("PrintJob: invalid threshold");
    });

    it("reverts if threshold exceeds fragment count", async function () {
      await expect(
        printJob
          .connect(owner)
          .createJob(VALID_CID, makeFragments(3), 4, printer.address, ONE_HOUR)
      ).to.be.revertedWith("PrintJob: invalid threshold");
    });

    it("reverts if printer is the zero address", async function () {
      await expect(
        printJob
          .connect(owner)
          .createJob(
            VALID_CID,
            makeFragments(3),
            2,
            ethers.ZeroAddress,
            ONE_HOUR
          )
      ).to.be.revertedWith("PrintJob: zero printer address");
    });

    it("reverts if owner tries to assign themselves as printer", async function () {
      await expect(
        printJob
          .connect(owner)
          .createJob(VALID_CID, makeFragments(3), 2, owner.address, ONE_HOUR)
      ).to.be.revertedWith("PrintJob: owner cannot be printer");
    });

    it("reverts if printer is not in the registry", async function () {
      await expect(
        printJob
          .connect(owner)
          .createJob(
            VALID_CID,
            makeFragments(3),
            2,
            stranger.address,
            ONE_HOUR
          )
      ).to.be.revertedWith("PrintJob: printer not in registry");
    });

    it("reverts if expiry is less than 5 minutes", async function () {
      await expect(
        printJob
          .connect(owner)
          .createJob(
            VALID_CID,
            makeFragments(3),
            2,
            printer.address,
            FIVE_MINUTES - 1
          )
      ).to.be.revertedWith("PrintJob: expiry must be 5 min to 24 hrs");
    });

    it("reverts if expiry exceeds 24 hours", async function () {
      await expect(
        printJob
          .connect(owner)
          .createJob(
            VALID_CID,
            makeFragments(3),
            2,
            printer.address,
            24 * ONE_HOUR + 1
          )
      ).to.be.revertedWith("PrintJob: expiry must be 5 min to 24 hrs");
    });

    it("increments job count with each new job", async function () {
      await printJob
        .connect(owner)
        .createJob(VALID_CID, makeFragments(3), 2, printer.address, ONE_HOUR);
      await printJob
        .connect(owner)
        .createJob(VALID_CID, makeFragments(3), 2, printer.address, ONE_HOUR);

      expect(await printJob.jobCount()).to.equal(2);
    });
  });

  // ── claimJob() ──────────────────────────────────────────────────────────────

  describe("claimJob()", function () {
    beforeEach(async function () {
      await printJob
        .connect(owner)
        .createJob(VALID_CID, makeFragments(3), 2, printer.address, ONE_HOUR);
    });

    it("printer can claim a PENDING job", async function () {
      await expect(printJob.connect(printer).claimJob(0))
        .to.emit(printJob, "JobClaimed")
        .withArgs(0, printer.address, (v) => v > 0n);

      const job = await printJob.getJob(0);
      expect(job.status).to.equal(1); // CLAIMED
    });

    it("reverts if a stranger tries to claim", async function () {
      await expect(
        printJob.connect(stranger).claimJob(0)
      ).to.be.revertedWith("PrintJob: not assigned printer");
    });

    it("reverts if job is already claimed", async function () {
      await printJob.connect(printer).claimJob(0);
      await expect(
        printJob.connect(printer).claimJob(0)
      ).to.be.revertedWith("PrintJob: job not PENDING");
    });

    it("reverts if job has expired", async function () {
      await time.increase(ONE_HOUR + 1);
      await expect(
        printJob.connect(printer).claimJob(0)
      ).to.be.revertedWith("PrintJob: job expired");
    });

    it("reverts if job does not exist", async function () {
      await expect(
        printJob.connect(printer).claimJob(999)
      ).to.be.revertedWith("PrintJob: job does not exist");
    });

    it("reverts if printer was deregistered before claiming", async function () {
      await registry.connect(printer).deregisterShop(printer.address);
      await expect(
        printJob.connect(printer).claimJob(0)
      ).to.be.revertedWith("PrintJob: printer not registered");
    });
  });

  // ── completePrint() ─────────────────────────────────────────────────────────

  describe("completePrint()", function () {
    beforeEach(async function () {
      await printJob
        .connect(owner)
        .createJob(VALID_CID, makeFragments(3), 2, printer.address, ONE_HOUR);
      await printJob.connect(printer).claimJob(0);
    });

    it("printer can complete a CLAIMED job", async function () {
      await expect(printJob.connect(printer).completePrint(0))
        .to.emit(printJob, "JobCompleted")
        .withArgs(0, (v) => v > 0n);

      const job = await printJob.getJob(0);
      expect(job.status).to.equal(2); // COMPLETED
      expect(job.completedAt).to.be.greaterThan(0);
    });

    it("destroys key material — CID cleared after completion", async function () {
      await printJob.connect(printer).completePrint(0);
      const job = await printJob.getJob(0);
      expect(job.ipfsCID).to.equal("");
      expect(job.fragmentCount).to.equal(0);
    });

    it("reverts if job is not CLAIMED", async function () {
      // Create a fresh PENDING job
      await printJob
        .connect(owner)
        .createJob(VALID_CID, makeFragments(3), 2, printer.address, ONE_HOUR);
      await expect(
        printJob.connect(printer).completePrint(1)
      ).to.be.revertedWith("PrintJob: job not CLAIMED");
    });

    it("reverts if a stranger tries to complete", async function () {
      await expect(
        printJob.connect(stranger).completePrint(0)
      ).to.be.revertedWith("PrintJob: not assigned printer");
    });
  });

  // ── cancelJob() ─────────────────────────────────────────────────────────────

  describe("cancelJob()", function () {
    beforeEach(async function () {
      await printJob
        .connect(owner)
        .createJob(VALID_CID, makeFragments(3), 2, printer.address, ONE_HOUR);
    });

    it("owner can cancel a PENDING job", async function () {
      await expect(printJob.connect(owner).cancelJob(0))
        .to.emit(printJob, "JobCancelled")
        .withArgs(0, (v) => v > 0n);

      const job = await printJob.getJob(0);
      expect(job.status).to.equal(3); // CANCELLED
    });

    it("destroys key material on cancel", async function () {
      await printJob.connect(owner).cancelJob(0);
      const job = await printJob.getJob(0);
      expect(job.ipfsCID).to.equal("");
      expect(job.fragmentCount).to.equal(0);
    });

    it("reverts if a stranger tries to cancel", async function () {
      await expect(
        printJob.connect(stranger).cancelJob(0)
      ).to.be.revertedWith("PrintJob: not job owner");
    });

    it("reverts if trying to cancel a CLAIMED job", async function () {
      await printJob.connect(printer).claimJob(0);
      await expect(
        printJob.connect(owner).cancelJob(0)
      ).to.be.revertedWith("PrintJob: can only cancel PENDING job");
    });
  });

  // ── expireJob() ─────────────────────────────────────────────────────────────

  describe("expireJob()", function () {
    beforeEach(async function () {
      await printJob
        .connect(owner)
        .createJob(VALID_CID, makeFragments(3), 2, printer.address, ONE_HOUR);
    });

    it("anyone can expire a job after its expiry time", async function () {
      await time.increase(ONE_HOUR + 1);

      await expect(printJob.connect(stranger).expireJob(0))
        .to.emit(printJob, "JobExpired")
        .withArgs(0, (v) => v > 0n);

      const job = await printJob.getJob(0);
      expect(job.status).to.equal(4); // EXPIRED
    });

    it("destroys key material on expiry", async function () {
      await time.increase(ONE_HOUR + 1);
      await printJob.connect(stranger).expireJob(0);
      const job = await printJob.getJob(0);
      expect(job.ipfsCID).to.equal("");
      expect(job.fragmentCount).to.equal(0);
    });

    it("reverts if job has not yet expired", async function () {
      await expect(
        printJob.connect(stranger).expireJob(0)
      ).to.be.revertedWith("PrintJob: not yet expired");
    });

    it("reverts if job is already CLAIMED (not PENDING)", async function () {
      await printJob.connect(printer).claimJob(0);
      await time.increase(ONE_HOUR + 1);
      await expect(
        printJob.connect(stranger).expireJob(0)
      ).to.be.revertedWith("PrintJob: job not PENDING");
    });
  });

  // ── getKeyFragments() ───────────────────────────────────────────────────────

  describe("getKeyFragments()", function () {
    const fragments = makeFragments(3);

    beforeEach(async function () {
      await printJob
        .connect(owner)
        .createJob(VALID_CID, fragments, 2, printer.address, ONE_HOUR);
      await printJob.connect(printer).claimJob(0);
    });

    it("assigned printer can read key fragments on a CLAIMED job", async function () {
      const result = await printJob.connect(printer).getKeyFragments(0);
      expect(result.length).to.equal(3);
      // Verify returned bytes match the originals
      expect(result[0]).to.equal(ethers.hexlify(fragments[0]));
      expect(result[1]).to.equal(ethers.hexlify(fragments[1]));
      expect(result[2]).to.equal(ethers.hexlify(fragments[2]));
    });

    it("reverts if called by a non-printer", async function () {
      await expect(
        printJob.connect(stranger).getKeyFragments(0)
      ).to.be.revertedWith("PrintJob: not assigned printer");
    });

    it("reverts if job is not CLAIMED (PENDING)", async function () {
      // Create a new PENDING job
      await printJob
        .connect(owner)
        .createJob(VALID_CID, fragments, 2, printer.address, ONE_HOUR);
      await expect(
        printJob.connect(printer).getKeyFragments(1)
      ).to.be.revertedWith("PrintJob: fragments only available for CLAIMED jobs");
    });

    it("reverts after job is completed (fragments destroyed)", async function () {
      await printJob.connect(printer).completePrint(0);
      await expect(
        printJob.connect(printer).getKeyFragments(0)
      ).to.be.revertedWith("PrintJob: fragments only available for CLAIMED jobs");
    });
  });

  // ── getJobsByOwner() + getJobsByPrinter() ───────────────────────────────────

  describe("Pagination helpers", function () {
    beforeEach(async function () {
      // Create 3 jobs from owner → printer
      for (let i = 0; i < 3; i++) {
        await printJob
          .connect(owner)
          .createJob(VALID_CID, makeFragments(2), 2, printer.address, ONE_HOUR);
      }
      // Create 1 job from stranger → printer (stranger is not a printer so use secondPrinter)
      await registry
        .connect(secondPrinter)
        .registerShop("SecondShop", "Delhi");
      await printJob
        .connect(stranger)
        .createJob(VALID_CID, makeFragments(2), 2, secondPrinter.address, ONE_HOUR);
    });

    it("getJobsByOwner returns correct jobs", async function () {
      const ids = await printJob.getJobsByOwner(owner.address, 0, 10);
      expect(ids.length).to.equal(3);
      expect(ids.map((id) => Number(id))).to.deep.equal([0, 1, 2]);
    });

    it("getJobsByPrinter returns correct jobs", async function () {
      const ids = await printJob.getJobsByPrinter(printer.address, 0, 10);
      expect(ids.length).to.equal(3);
    });

    it("pagination limit is respected", async function () {
      const ids = await printJob.getJobsByOwner(owner.address, 0, 2);
      expect(ids.length).to.equal(2);
    });
  });
});
