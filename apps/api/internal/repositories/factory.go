package repositories

import (
	"database/sql"

	"cloudrive/api/internal/config"
	"cloudrive/api/internal/lib/secretbox"
)

type Repositories struct {
	Provider               ProviderRepository
	User                   UserRepository
	Organization           OrganizationRepository
	OrganizationMember     OrganizationMemberRepository
	Workspace              WorkspaceRepository
	WorkspaceMember        WorkspaceMemberRepository
	OrganizationInvitation OrganizationInvitationRepository
	StorageAccount         StorageAccountRepository
	S3Credential           S3CredentialRepository
	S3Bucket               S3BucketRepository
	ConnectGrant           ConnectGrantRepository
	OnboardingSurvey       OnboardingSurveyRepository
	Collection             CollectionRepository
}

func New(cfg config.ConfigApp, db *sql.DB, box *secretbox.SecretBox) Repositories {
	base := BaseRepository{cfg: &cfg, DB: db}

	return Repositories{
		Provider:               ProviderRepository{BaseRepository: base},
		User:                   UserRepository{BaseRepository: base},
		Organization:           OrganizationRepository{BaseRepository: base},
		OrganizationMember:     OrganizationMemberRepository{BaseRepository: base},
		Workspace:              WorkspaceRepository{BaseRepository: base},
		WorkspaceMember:        WorkspaceMemberRepository{BaseRepository: base},
		OrganizationInvitation: OrganizationInvitationRepository{BaseRepository: base},
		StorageAccount:         StorageAccountRepository{BaseRepository: base, Box: box},
		S3Credential:           S3CredentialRepository{BaseRepository: base, Box: box},
		S3Bucket:               S3BucketRepository{BaseRepository: base},
		ConnectGrant:           ConnectGrantRepository{BaseRepository: base},
		OnboardingSurvey:       OnboardingSurveyRepository{BaseRepository: base},
		Collection:             CollectionRepository{BaseRepository: base},
	}
}
